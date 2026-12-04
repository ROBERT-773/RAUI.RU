import { Body, Controller, Injectable, Module, Post } from '@nestjs/common';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { z } from 'zod';
import type {
  GeoJSONFeature,
  InfrastructureCategory,
  InfrastructureLayers,
  InfrastructurePoint,
} from '@raui/types/product';
import { Public, parse } from '../../common/security';
import { searchSchema } from '../search/contracts';

const categories = [
  'school',
  'kindergarten',
  'pharmacy',
  'clinic',
  'shop',
  'parking',
] as const satisfies readonly InfrastructureCategory[];
const maxPoints = 200;
type Bounds = [number, number, number, number];
type View = Pick<
  InfrastructureLayers,
  'categories' | 'truncated' | 'attribution'
> & { pois: GeoJSONFeature[] };

export const geoLayersInput = z
  .object({
    bounds: searchSchema.shape.bounds.unwrap(),
    locality: z.string().max(150).optional(),
    kind: z.enum(['district', 'okrug']).default('district'),
    categories: z.array(z.enum(categories)).max(categories.length).optional(),
  })
  .strict();

const geoFeatureResponse = z.object({
  type: z.literal('Feature'),
  geometry: z.object({ type: z.string(), coordinates: z.unknown() }),
  properties: z.record(z.string(), z.unknown()),
});
export const geoLayersResponse = z.object({
  configured: z.boolean(),
  categories: z.array(z.enum(categories)),
  truncated: z.boolean(),
  pois: z
    .array(
      z.union([
        z.object({
          type: z.literal('Feature'),
          geometry: z.object({
            type: z.literal('Point'),
            coordinates: z.tuple([z.number(), z.number()]),
          }),
          properties: z.object({
            id: z.string(),
            category: z.enum(categories),
            name: z.string().nullable(),
          }),
        }),
        geoFeatureResponse,
      ]),
    )
    .max(maxPoints),
  boundaries: z.array(geoFeatureResponse),
  attribution: z
    .object({ text: z.string(), url: z.url(), sourceUrl: z.url().optional() })
    .optional(),
});

export abstract class GeoLayersProvider {
  abstract boundaries(
    kind: 'district' | 'okrug',
    locality: string,
  ): Promise<GeoJSONFeature[]>;
  abstract pois(
    bounds: [number, number, number, number],
  ): Promise<GeoJSONFeature[]>;
  abstract readonly configured: boolean;
  get infrastructureAvailable() {
    return false;
  }
  async viewport(
    bounds: Bounds,
    selected?: InfrastructureCategory[],
  ): Promise<View> {
    const points = await this.pois(bounds);
    const available = categories.filter((category) =>
      points.some((point) => point.properties.category === category),
    );
    const eligible = selected
      ? points.filter((point) =>
          selected.some((category) => point.properties.category === category),
        )
      : points;
    return {
      pois: eligible.slice(0, maxPoints),
      categories: available,
      truncated: eligible.length > maxPoints,
    };
  }
}
@Injectable()
export class EmptyGeoLayers extends GeoLayersProvider {
  readonly configured = false;
  async boundaries() {
    return [];
  }
  async pois() {
    return [];
  }
}

export class OsmGeoLayers extends GeoLayersProvider {
  private db: DatabaseSync | undefined;
  private supported: InfrastructureCategory[] = [];
  private pointQuery?: StatementSync;
  private categoryQuery?: StatementSync;
  private attribution: NonNullable<InfrastructureLayers['attribution']> = {
    text: '© OpenStreetMap contributors',
    url: 'https://www.openstreetmap.org/copyright',
  };

  constructor(path?: string) {
    super();
    if (!path) return;
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(path, { readOnly: true });
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
      const inView = `FROM pois WHERE category=?
        AND longitude BETWEEN ? AND ? AND latitude BETWEEN ? AND ?
        AND length(osm_id) BETWEEN 1 AND 64`;
      const one = db.prepare('SELECT 1 ' + inView + ' LIMIT 1');
      this.supported = categories.filter((kind) =>
        Boolean(one.get(kind, -180, 180, -90, 90)),
      );
      if (!this.supported.length) {
        db.close();
        return;
      }
      this.pointQuery = db.prepare(
        `SELECT osm_id, NULLIF(trim(substr(name,1,240)),'') AS name, longitude,latitude ${inView}
         ORDER BY longitude,latitude LIMIT ?`,
      );
      this.categoryQuery = one;
      this.db = db;
    } catch {
      db?.close();
      return;
    }
    try {
      const raw = db
        .prepare("SELECT value FROM metadata WHERE key='provider_url'")
        .get()?.value;
      if (typeof raw === 'string' && raw.length <= 2048) {
        const source = new URL(raw);
        if (
          source.protocol === 'https:' &&
          !source.username &&
          !source.password
        )
          this.attribution.sourceUrl = source.href;
      }
    } catch {
      // Older point indexes may omit optional extract metadata.
    }
  }
  get configured() {
    return Boolean(this.db);
  }
  get infrastructureAvailable() {
    return this.configured;
  }
  async boundaries() {
    return [];
  }
  async pois(bounds: Bounds) {
    return (await this.viewport(bounds)).pois;
  }
  async viewport(
    [west, south, east, north]: Bounds,
    selected?: InfrastructureCategory[],
  ): Promise<View> {
    const available: InfrastructureCategory[] = [];
    const batches: InfrastructurePoint[][] = [];
    if (!this.db || !this.pointQuery || !this.categoryQuery)
      return { categories: [], pois: [], truncated: false };
    for (const category of this.supported) {
      const args = [category, west, east, south, north];
      if (selected && !selected.includes(category)) {
        if (this.categoryQuery.get(...args)) available.push(category);
        continue;
      }
      const rows = this.pointQuery.all(...args, maxPoints + 1);
      if (!rows.length) continue;
      available.push(category);
      batches.push(
        rows.map((row) => ({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [Number(row.longitude), Number(row.latitude)],
          },
          properties: {
            id: String(row.osm_id),
            category,
            name: typeof row.name === 'string' ? row.name : null,
          },
        })),
      );
    }
    // Round-robin keeps a busy layer from hiding other selected kinds in a dense viewport.
    const features: InfrastructurePoint[] = [];
    const found = batches.reduce((n, batch) => n + batch.length, 0);
    for (let i = 0; features.length < Math.min(found, maxPoints); i++) {
      for (const batch of batches)
        if (batch[i] && features.length < maxPoints) features.push(batch[i]!);
    }
    return {
      categories: available,
      pois: features,
      truncated: found > maxPoints,
      attribution: this.attribution,
    };
  }
  onModuleDestroy() {
    this.db?.close();
    this.db = undefined;
  }
}
@Injectable()
export class GeoLayers {
  constructor(readonly provider: GeoLayersProvider) {}
  async lookup(body: unknown) {
    const input = parse(geoLayersInput, body);
    const [points, boundaries] = await Promise.all([
      this.provider.viewport(input.bounds, input.categories),
      input.locality
        ? this.provider.boundaries(input.kind, input.locality)
        : Promise.resolve([]),
    ]);
    return { configured: this.provider.configured, ...points, boundaries };
  }
}
@Controller('v1/geo/layers')
export class GeoLayersController {
  constructor(readonly layers: GeoLayers) {}
  @Public() @Post() lookup(@Body() body: unknown) {
    return this.layers.lookup(body);
  }
}
@Module({
  controllers: [GeoLayersController],
  providers: [
    GeoLayers,
    {
      provide: GeoLayersProvider,
      useFactory: () => new OsmGeoLayers(process.env.OSM_ADDRESS_DB),
    },
  ],
  exports: [GeoLayersProvider],
})
export class GeoLayersModule {}
