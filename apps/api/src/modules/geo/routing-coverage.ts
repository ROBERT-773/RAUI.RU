import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import type { TravelArea, TravelCoverage } from '@raui/types/product';
import type { Database } from '../database/database';

const position = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const ring = z
  .array(position)
  .min(4)
  .refine(
    (points) =>
      points[0]?.[0] === points.at(-1)?.[0] &&
      points[0]?.[1] === points.at(-1)?.[1],
  );
export const polygonSchema = z.array(ring).min(1);
export const routingGeometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Polygon'), coordinates: polygonSchema }),
  z.object({
    type: z.literal('MultiPolygon'),
    coordinates: z.array(polygonSchema).min(1),
  }),
]);
const feature = z.object({
  type: z.literal('Feature'),
  geometry: routingGeometry,
});
const coverageFile = z.union([
  routingGeometry,
  feature,
  z.object({
    type: z.literal('FeatureCollection'),
    features: z.array(feature).min(1),
  }),
]);
export type RoutingFootprint = {
  fingerprint: string;
  geometry: TravelArea['geometry'];
  regions: string[];
  credit: TravelCoverage;
};
function publicLink(value: string | undefined) {
  if (!value) return;
  try {
    const link = new URL(value);
    if (link.protocol === 'https:' && !link.username && !link.password)
      return link.href;
  } catch {
    /* A malformed operator setting disables this source. */
  }
}
export class RoutingCoverage {
  private cached?: {
    key: string;
    until: number;
    value: Promise<RoutingFootprint | undefined>;
  };
  constructor(private readonly db: Database) {}
  async load() {
    const {
      VALHALLA_COVERAGE_FILE: file,
      VALHALLA_COVERAGE_GEOJSON: inline,
      VALHALLA_COVERAGE_LABEL: label,
      VALHALLA_SOURCE_URL: source,
      VALHALLA_ATTRIBUTION: attribution,
      VALHALLA_ATTRIBUTION_URL: license,
      VALHALLA_REGION_CODES: regionList,
    } = process.env;
    const sourceUrl = publicLink(source),
      attributionUrl = publicLink(license);
    if (
      !label?.trim() ||
      !attribution?.trim() ||
      !sourceUrl ||
      !attributionUrl ||
      Boolean(file) === Boolean(inline)
    )
      return;
    if (
      (inline && Buffer.byteLength(inline) > 65536) ||
      (file && !isAbsolute(file))
    )
      return;
    const key = JSON.stringify([
      file,
      inline,
      label,
      sourceUrl,
      attribution,
      attributionUrl,
      regionList,
    ]);
    if (this.cached?.key === key && this.cached.until > Date.now())
      return this.cached.value;
    const regions = (regionList ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (regions.some((code) => !/^[a-z][a-z0-9_]{0,49}$/.test(code))) return;
    const value = (async () => {
      try {
        let raw = inline;
        if (file) {
          const size = await stat(file);
          if (!size.isFile() || size.size > 2 * 1024 * 1024) return;
          raw = await readFile(file, 'utf8');
        }
        const data = coverageFile.parse(JSON.parse(raw!));
        const parts =
          data.type === 'FeatureCollection'
            ? data.features.map((f) => f.geometry)
            : data.type === 'Feature'
              ? [data.geometry]
              : [data];
        const geometry: TravelArea['geometry'] = {
          type: 'MultiPolygon',
          coordinates: parts.flatMap((g) =>
            g.type === 'Polygon' ? [g.coordinates] : g.coordinates,
          ),
        };
        const [row] = await this.db.rows<{ valid: boolean }>(
          'SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)) AS valid',
          [JSON.stringify(geometry)],
        );
        if (!row?.valid) return;
        const credit = {
          label: label.trim().slice(0, 220),
          sourceUrl,
          attribution: attribution.trim().slice(0, 300),
          attributionUrl,
        };
        const fingerprint = createHash('sha256')
          .update(JSON.stringify([geometry, credit, regions]))
          .digest('hex');
        return { fingerprint, geometry, regions, credit };
      } catch {
        return;
      }
    })();
    this.cached = { key, value, until: Date.now() + 60000 };
    return value;
  }
}
