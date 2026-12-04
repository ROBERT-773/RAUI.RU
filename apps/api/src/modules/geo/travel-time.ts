import {
  Body,
  Controller,
  Injectable,
  Post,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { TravelArea, TravelTimeFilter } from '@raui/types/product';
import { z } from 'zod';
import { Public, parse } from '../../common/security';
import { Database } from '../database/database';
import {
  routingGeometry,
  polygonSchema,
  RoutingCoverage,
  type RoutingFootprint,
} from './routing-coverage';

export const travelTimeSchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    mode: z.enum(['pedestrian', 'bicycle', 'auto']),
    minutes: z.union([
      z.literal(10),
      z.literal(15),
      z.literal(20),
      z.literal(30),
      z.literal(45),
    ]),
  })
  .strict();

export const travelCoverageSchema = z.object({
  label: z.string(),
  sourceUrl: z.string().url(),
  attribution: z.string(),
  attributionUrl: z.string().url(),
});
export const travelAreaResponseSchema = z.object({
  geometry: z.object({
    type: z.literal('MultiPolygon'),
    coordinates: z.array(polygonSchema).min(1),
  }),
  coverage: travelCoverageSchema,
});
const collection = z.object({
  type: z.literal('FeatureCollection'),
  features: z
    .array(
      z.object({
        type: z.literal('Feature'),
        properties: z.object({
          contour: z.number(),
          metric: z.literal('time'),
        }),
        geometry: routingGeometry,
      }),
    )
    .max(256),
});

function providerUrl() {
  const value = process.env.VALHALLA_URL?.trim();
  if (!value) return;
  try {
    const url = new URL(value);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return;
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url;
  } catch {
    return;
  }
}
function unavailable() {
  return new ServiceUnavailableException(
    'Расчёт времени в пути сейчас недоступен.',
  );
}
function uncovered() {
  return new UnprocessableEntityException(
    'Для этой точки и способа передвижения нет доступной дорожной сети.',
  );
}
async function boundedJson(
  response: Response,
  limit: number,
): Promise<unknown> {
  if (!response.body) throw unavailable();
  const reader = response.body.getReader();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw unavailable();
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}

@Injectable()
export class TravelAreas {
  private health?: { url: string; until: number; value: Promise<boolean> };
  private readonly cache = new Map<
    string,
    { until: number; bytes: number; area: TravelArea }
  >();
  private cachedBytes = 0;
  private readonly pending = new Map<string, Promise<TravelArea>>();
  private readonly coverage: RoutingCoverage;
  constructor(private readonly db: Database) {
    this.coverage = new RoutingCoverage(db);
  }
  async information(scope: {
    regionCode?: string | undefined;
    bounds?: [number, number, number, number] | undefined;
  }) {
    if (!providerUrl()) return;
    const footprint = await this.coverage.load();
    if (
      !footprint ||
      (scope.regionCode &&
        footprint.regions.length &&
        !footprint.regions.includes(scope.regionCode))
    )
      return;
    if (scope.bounds) {
      try {
        const [row] = await this.db.rows<{ intersects: boolean }>(
          'SELECT ST_Intersects(ST_SetSRID(ST_GeomFromGeoJSON($1),4326),ST_MakeEnvelope($2,$3,$4,$5,4326)) AS intersects',
          [JSON.stringify(footprint.geometry), ...scope.bounds],
        );
        if (!row?.intersects) return;
      } catch {
        return;
      }
    }
    if (await this.available()) return footprint.credit;
  }
  async available(): Promise<boolean> {
    const base = providerUrl();
    if (!base || !(await this.coverage.load())) return false;
    const url = base.href;
    if (this.health?.url === url && this.health.until > Date.now())
      return this.health.value;
    const value = (async () => {
      try {
        const response = await fetch(new URL('status', base), {
          signal: AbortSignal.timeout(1600),
          redirect: 'error',
        });
        if (!response.ok) {
          await response.body?.cancel();
          return false;
        }
        return z
          .object({
            version: z.string().min(1),
            tileset_last_modified: z.number().positive(),
          })
          .safeParse(await boundedJson(response, 65536)).success;
      } catch {
        return false;
      }
    })();
    this.health = { url, until: Date.now() + 30000, value };
    return value;
  }
  async walkMinutes(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
  ) {
    const base = providerUrl();
    const footprint = await this.coverage.load();
    if (!base || !footprint) throw unavailable();
    const [scope] = await this.db.rows<{ ok: boolean }>(
      `SELECT ST_Covers(area,a) AND ST_Covers(area,b) AND ST_DWithin(a::geography,b::geography,8000) AS ok
       FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) area,
         ST_SetSRID(ST_MakePoint($2,$3),4326) a, ST_SetSRID(ST_MakePoint($4,$5),4326) b) coords`,
      [JSON.stringify(footprint.geometry), from.lon, from.lat, to.lon, to.lat],
    );
    if (!scope?.ok) throw uncovered();
    const response = await fetch(new URL('route', base), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        locations: [from, to],
        costing: 'pedestrian',
        directions_type: 'none',
      }),
    });
    if (!response.ok) throw uncovered();
    const trip = z
      .object({
        trip: z.object({
          summary: z.object({ time: z.number().min(0).max(14400) }),
        }),
      })
      .safeParse(await boundedJson(response, 512 * 1024));
    if (!trip.success) throw unavailable();
    return {
      minutes: Math.max(1, Math.ceil(trip.data.trip.summary.time / 60)),
    };
  }
  async resolve(filter: TravelTimeFilter): Promise<TravelArea> {
    const base = providerUrl();
    if (!base) throw unavailable();
    const footprint = await this.coverage.load();
    if (!footprint) throw unavailable();
    const key = JSON.stringify([
      base.href,
      footprint.fingerprint,
      filter.latitude,
      filter.longitude,
      filter.mode,
      filter.minutes,
    ]);
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.area;
    if (cached) {
      this.cache.delete(key);
      this.cachedBytes -= cached.bytes;
    }
    const running = this.pending.get(key);
    if (running) return running;
    if (this.pending.size >= 12) throw unavailable();
    const work = this.calculate(base, filter, footprint)
      .then((area) => {
        const bytes = Buffer.byteLength(JSON.stringify(area));
        const byteLimit = 12 * 1024 * 1024;
        if (bytes <= byteLimit) {
          while (
            this.cache.size &&
            (this.cache.size >= 64 || this.cachedBytes + bytes > byteLimit)
          ) {
            const oldest = this.cache.entries().next().value;
            if (!oldest) break;
            this.cache.delete(oldest[0]);
            this.cachedBytes -= oldest[1].bytes;
          }
          this.cache.set(key, {
            until: Date.now() + 15 * 60 * 1000,
            bytes,
            area,
          });
          this.cachedBytes += bytes;
        }
        return area;
      })
      .finally(() => {
        this.pending.delete(key);
      });
    this.pending.set(key, work);
    return work;
  }
  private async calculate(
    base: URL,
    filter: TravelTimeFilter,
    footprint: RoutingFootprint,
  ): Promise<TravelArea> {
    try {
      const scope = JSON.stringify(footprint.geometry);
      const [origin] = await this.db.rows<{ inside: boolean }>(
        'SELECT ST_Covers(ST_SetSRID(ST_GeomFromGeoJSON($1),4326),ST_SetSRID(ST_MakePoint($2,$3),4326)) AS inside',
        [scope, filter.longitude, filter.latitude],
      );
      if (!origin?.inside)
        throw new UnprocessableEntityException(
          'Точка находится вне зоны дорожных данных.',
        );
      const response = await fetch(new URL('isochrone', base), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(6500),
        body: JSON.stringify({
          locations: [{ lat: filter.latitude, lon: filter.longitude }],
          costing: filter.mode,
          contours: [{ time: filter.minutes }],
          polygons: true,
          denoise: 0,
        }),
      });
      const data = await boundedJson(response, 2 * 1024 * 1024);
      if (!response.ok) {
        const error = z.object({ error_code: z.number() }).safeParse(data);
        if (error.success && [170, 171, 442].includes(error.data.error_code))
          throw uncovered();
        throw unavailable();
      }
      const payload = collection.parse(data);
      if (!payload.features.length) throw uncovered();
      if (payload.features.some((f) => f.properties.contour !== filter.minutes))
        throw unavailable();
      // Each Polygon is one shell followed by its own holes; MultiPolygon preserves islands.
      const coordinates = payload.features.flatMap((f) =>
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates]
          : f.geometry.coordinates,
      );
      const shape: TravelArea['geometry'] = {
        type: 'MultiPolygon',
        coordinates,
      };
      const [clipped] = await this.db.rows<{
        geometry: TravelArea['geometry'];
      }>(
        `WITH source AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS area, ST_SetSRID(ST_GeomFromGeoJSON($2),4326) AS scope),
          valid AS (SELECT CASE WHEN ST_IsValid(area) THEN area ELSE ST_UnaryUnion(ST_CollectionExtract(ST_MakeValid(area),3)) END AS area,scope FROM source),
          clipped AS (SELECT ST_ForcePolygonCCW(ST_Multi(ST_CollectionExtract(CASE WHEN ST_Covers(scope,area) THEN area ELSE ST_Intersection(scope,area) END,3))) AS geom FROM valid)
          SELECT ST_AsGeoJSON(geom,15)::jsonb AS geometry FROM clipped WHERE NOT ST_IsEmpty(geom) AND ST_IsValid(geom)`,
        [JSON.stringify(shape), scope],
      );
      if (!clipped?.geometry) throw uncovered();
      return { geometry: clipped.geometry, coverage: footprint.credit };
    } catch (error) {
      if (error instanceof UnprocessableEntityException) throw error;
      throw unavailable();
    }
  }
}

@Controller('v1/geo/travel-time')
export class TravelTimeController {
  constructor(private readonly areas: TravelAreas) {}
  @Post('walk-to-station') walk(@Body() body: unknown) {
    const point = z.strictObject({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    });
    const { from, to } = parse(
      z.strictObject({ from: point, to: point }),
      body,
    );
    return this.areas.walkMinutes(from, to);
  }
  @Public() @Post() preview(@Body() body: unknown) {
    return this.areas.resolve(parse(travelTimeSchema, body));
  }
}
