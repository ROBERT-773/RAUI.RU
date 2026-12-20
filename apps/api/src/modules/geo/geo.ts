import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Injectable,
  Module,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { Public, parse } from '../../common/security';
import { TravelAreas, TravelTimeController } from './travel-time';
import {
  addressDistanceMeters,
  hasNumberedHouse,
  sameNumberedHouse,
  hasPrivateUnit,
  lookupOfflineAddresses,
  normalizeAddressText,
  reverseOfflineAddresses,
  type OfflineAddressScope,
} from './offline-addresses';
import { Database, Sql } from '../database/database';
import { nearbyPredicate, publicOfferSource } from '../search/nearby';
import { loadConfig } from '../../config';
import { join } from 'node:path';
import {
  RegionCatalogue,
  regionCodeSchema,
  RegionsController,
  loadRegionDocuments,
} from './regions';
export const addressSchema = z
  .object({
    formatted: z.string().trim().min(3).max(500),
    locality: z.string().trim().min(1).max(100),
    regionCode: regionCodeSchema.optional(),
    district: z.string().max(100).optional(),
    longitude: z.number().min(-180).max(180),
    latitude: z.number().min(-90).max(90),
  })
  .strict();
// Only manual listing creation permits an unresolved address. Keep imports,
// reverse lookup and confirmed edits strict.
export const listingAddressSchema = addressSchema
  .partial({ longitude: true, latitude: true })
  .refine(
    (a) => (a.longitude == null) === (a.latitude == null),
    'Нужна точка целиком или адрес без точки',
  );
export type AddressInput = z.infer<typeof addressSchema>;
export const publishedEditAddressSchema = addressSchema
  .extend({ regionCode: regionCodeSchema })
  .describe('House address and coordinates confirmed by the address provider.');
export type PublishedEditAddress = z.infer<typeof publishedEditAddressSchema>;

export function sameHouseAddress(
  left: Pick<PublishedEditAddress, 'formatted' | 'locality'> & {
    regionCode?: string | null | undefined;
  },
  right: PublishedEditAddress,
) {
  return (
    left.regionCode === right.regionCode &&
    normalizeAddressText(left.locality) ===
      normalizeAddressText(right.locality) &&
    normalizeAddressText(left.formatted) ===
      normalizeAddressText(right.formatted)
  );
}

export const reverseAddressInput = addressSchema.pick({
  latitude: true,
  longitude: true,
});
const reverseAddress = addressSchema.extend({
  regionCode: regionCodeSchema,
  source: z.enum(['catalogue', 'openstreetmap']),
  attribution: z.string().optional(),
  attributionUrl: z.url().optional(),
  houseHints: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .optional(),
});
export const reverseAddressResponse = z.array(reverseAddress).max(3);
const reverseRadiusMeters = 30;
type AddressScope = OfflineAddressScope;
export abstract class Geocoder {
  abstract lookup(query: string, scope?: AddressScope): Promise<AddressInput[]>;
}
@Injectable()
export class HttpGeocoder extends Geocoder {
  async lookup(query: string, scope?: AddressScope) {
    const index = process.env.OSM_ADDRESS_DB?.trim();
    if (index) {
      try {
        const hits = lookupOfflineAddresses(index, query, scope);
        if (hits.length) return hits;
      } catch {
        // An unavailable optional index leaves the configured providers available.
      }
    }
    const config = loadConfig();
    if (!config.GEOCODER_URL)
      throw new ServiceUnavailableException(
        'Geocoder unavailable; manual coordinates supported',
      );
    const url = new URL(config.GEOCODER_URL);
    url.searchParams.set('q', query);
    if (scope?.regionCode) url.searchParams.set('regionCode', scope.regionCode);
    if (scope?.locality) url.searchParams.set('locality', scope.locality);
    const response = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
      headers: config.GEOCODER_TOKEN
        ? { Authorization: `Bearer ${config.GEOCODER_TOKEN}` }
        : {},
    });
    if (!response.ok)
      throw new ServiceUnavailableException('Geocoder unavailable');
    return parse(z.array(addressSchema).max(20), await response.json());
  }
}
@Injectable()
export class Geo {
  constructor(
    private readonly db: Database,
    private readonly regions: RegionCatalogue,
    private readonly geocoder: Geocoder,
  ) {}
  async confirmPublishedEditAddress(
    address: PublishedEditAddress,
  ): Promise<PublishedEditAddress> {
    this.regions.assertConfigured(address.regionCode);
    if (!hasNumberedHouse(address.formatted, address.locality))
      throw new BadRequestException('Укажите подтверждённый адрес дома.');

    let candidates: AddressInput[];
    try {
      candidates = await this.geocoder.lookup(address.formatted, {
        regionCode: address.regionCode,
        locality: address.locality,
      });
    } catch {
      throw new ServiceUnavailableException(
        'Проверка адреса временно недоступна. Повторите попытку.',
      );
    }

    const closest = candidates
      .filter((candidate) => sameHouseAddress(candidate, address))
      .map((candidate) => ({
        candidate,
        distance: addressDistanceMeters(candidate, address),
      }))
      .sort((left, right) => left.distance - right.distance)
      .find(({ distance }) => distance <= reverseRadiusMeters)?.candidate;
    if (!closest)
      throw new BadRequestException(
        'Адрес и точка не совпали с подсказкой. Выберите адрес дома ещё раз.',
      );

    return {
      formatted: closest.formatted,
      locality: closest.locality,
      regionCode: address.regionCode,
      latitude: closest.latitude,
      longitude: closest.longitude,
      ...(closest.district && { district: closest.district }),
    };
  }
  async create(
    sql: Sql,
    address: z.infer<typeof listingAddressSchema>,
    provider: 'manual' | 'geocoder' = 'manual',
  ) {
    if (address.regionCode !== undefined)
      this.regions.assertConfigured(address.regionCode);
    if (
      address.longitude == null &&
      address.latitude == null &&
      address.formatted.length <= 300 &&
      address.regionCode &&
      hasNumberedHouse(address.formatted, address.locality) &&
      !hasPrivateUnit(address.formatted, address.locality, address.district)
    ) {
      try {
        const scope = {
          regionCode: address.regionCode,
          locality: address.locality,
        };
        const exact = (
          await this.geocoder.lookup(address.formatted, {
            ...scope,
            address: address.formatted,
          })
        ).filter(
          (match) =>
            match.regionCode === scope.regionCode &&
            normalizeAddressText(match.locality) ===
              normalizeAddressText(scope.locality) &&
            sameNumberedHouse(
              address.formatted,
              match.formatted,
              match.locality,
            ),
        );
        if (exact.length === 1 && exact[0]) {
          address = {
            ...address,
            latitude: exact[0].latitude,
            longitude: exact[0].longitude,
          };
          provider = 'geocoder';
        }
      } catch {
        /* Optional lookup must never prevent moderation. */
      }
    }
    const [row] = await this.db.rows<{ id: string }>(
      'INSERT INTO addresses(formatted,locality,district,point,region_code,provider) VALUES($1,$2,$3,CASE WHEN $4::float8 IS NULL OR $5::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($4,$5),4326) END,$6,$7) RETURNING id',
      [
        address.formatted,
        address.locality,
        address.district ?? null,
        address.longitude,
        address.latitude,
        address.regionCode ?? null,
        provider,
      ],
      sql,
    );
    return row!.id;
  }
  async read(id: string, sql: Sql = this.db.pool) {
    const [row] = await this.db.rows<{
      id: string;
      formatted: string;
      locality: string;
      district: string | null;
      longitude: number | null;
      latitude: number | null;
      coordinatesUnconfirmed: boolean;
      provider: string | null;
      regionCode: string | null;
    }>(
      'SELECT id,formatted,locality,district,ST_X(point) AS longitude,ST_Y(point) AS latitude,coordinates_unconfirmed AS "coordinatesUnconfirmed",provider,region_code AS "regionCode" FROM addresses WHERE id=$1',
      [id],
      sql,
    );
    return row;
  }
}
@Injectable()
export class AddressSuggestions {
  constructor(
    private readonly provider: Geocoder,
    private readonly db: Database,
  ) {}
  async lookup(params: unknown, publicReference = false) {
    const query = parse(
      z.object({
        q: z.string().trim().min(3).max(300),
        address: z.string().trim().min(3).max(300).optional(),
        locality: z.string().trim().max(100).optional(),
        regionCode: regionCodeSchema.optional(),
      }),
      params,
    );
    if (hasPrivateUnit(query.q, query.address, query.locality)) return [];
    try {
      const matches = await this.provider.lookup(query.q, query);
      const city = (value: string) =>
        value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
      const scoped = matches.filter(
        (match) =>
          !hasPrivateUnit(match.formatted, match.locality, match.district) &&
          (!query.regionCode ||
            match.regionCode === query.regionCode ||
            (!publicReference && !match.regionCode)) &&
          (!publicReference ||
            !query.locality ||
            city(match.locality) === city(query.locality)),
      );
      if (scoped.length) {
        if (publicReference || !query.address) return scoped;
        const typed = query.address;
        return scoped.map((match) => ({
          ...match,
          exactHouse: sameNumberedHouse(typed, match.formatted, match.locality),
        }));
      }
    } catch {
      /* The public inventory can still provide known house coordinates. */
    }
    return (await this.catalogue(query)).filter(
      (match) =>
        !hasPrivateUnit(match.formatted, match.locality, match.district),
    );
  }

  async reverse(
    params: unknown,
  ): Promise<z.infer<typeof reverseAddressResponse>> {
    const origin = parse(reverseAddressInput, params);
    const index = process.env.OSM_ADDRESS_DB?.trim();
    if (index) {
      try {
        const houses = reverseOfflineAddresses(
          index,
          origin,
          reverseRadiusMeters,
        );
        if (houses.length) return houses;
      } catch {
        // An unavailable or incompatible offline index leaves the catalogue available.
      }
    }

    const values: number[] = [origin.longitude, origin.latitude];
    const nearby = nearbyPredicate(
      { ...origin, radiusMeters: reverseRadiusMeters },
      (value) => '$' + values.push(value),
      'v.point',
    );
    const candidates = await this.db.rows(
      `SELECT v.address AS formatted, v.locality, v.district, v.region_code AS "regionCode",
              jsonb_strip_nulls(jsonb_build_object('floors',v.attributes->'floors','building_type',v.attributes->'building_type','building_year',v.attributes->'building_year')) AS "houseHints",
              v.latitude, v.longitude,
              ST_Distance(v.point::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography) AS distance
         FROM public_search_listings v
        WHERE ${nearby} AND v.region_code IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM listings l JOIN listing_sources s ON s.id=l.source_id
             WHERE l.id=v.id AND ${publicOfferSource}
          )
        ORDER BY distance, v.id LIMIT 30`,
      values,
    );
    const unique = new Map<string, z.infer<typeof reverseAddress>>();
    for (const {
      formatted,
      locality,
      regionCode,
      latitude,
      longitude,
      district,
      houseHints,
    } of candidates) {
      const match = reverseAddress.safeParse({
        formatted,
        locality,
        regionCode,
        latitude,
        longitude,
        ...(district && { district }),
        ...(houseHints && Object.keys(houseHints).length && { houseHints }),
        source: 'catalogue',
      });
      if (
        !match.success ||
        hasPrivateUnit(match.data.district) ||
        !hasNumberedHouse(match.data.formatted, match.data.locality)
      )
        continue;
      const key = [
        match.data.regionCode,
        match.data.locality,
        match.data.formatted,
      ]
        .join(',')
        .toLocaleLowerCase('ru');
      if (!unique.has(key)) unique.set(key, match.data);
      if (unique.size === 3) break;
    }
    return [...unique.values()];
  }

  async catalogue(query: {
    q: string;
    address?: string | undefined;
    regionCode?: string | undefined;
    locality?: string | undefined;
  }) {
    // Suggestions are drawn exclusively from the current public search projection.
    // Match house numbers as full tokens, so house 2 never selects house 22.
    const terms = [
      ...new Set(
        (query.address ?? query.q)
          .toLocaleLowerCase('ru')
          .replaceAll('ё', 'е')
          .match(/[а-яa-z0-9]+/gu) ?? [],
      ),
    ];
    if (!terms.length) return [];
    return this.db.rows<{
      formatted: string;
      locality: string;
      district: string | null;
      longitude: number;
      latitude: number;
    }>(
      `SELECT DISTINCT ON (v.region_code,v.locality,v.address)
      v.address AS formatted,v.locality,v.district,v.region_code AS "regionCode", v.longitude,v.latitude,
      'catalogue' AS source, jsonb_strip_nulls(jsonb_build_object(
        'building_year',v.attributes->'building_year','building_type',v.attributes->'building_type',
        'floors',v.attributes->'floors','metro',v.attributes->'metro',
        'metro_walk_minutes',v.attributes->'metro_walk_minutes')) AS "houseHints"
      FROM public_search_listings v
      WHERE ($1::text IS NULL OR v.region_code=$1)
        AND ($2::text='' OR lower(replace(v.locality,'ё','е'))=lower(replace($2,'ё','е')))
        AND regexp_split_to_array(replace(lower(v.address || ' ' || v.locality),'ё','е'),'[^а-яa-z0-9]+') @> $3::text[]
        AND v.latitude IS NOT NULL AND v.longitude IS NOT NULL
      ORDER BY v.region_code,v.locality,v.address,v.published_at DESC,v.id LIMIT 12`,
      [query.regionCode ?? null, query.locality ?? '', terms],
    );
  }
}
@Controller('v1/geo')
export class GeoController {
  constructor(private readonly suggestions: AddressSuggestions) {}
  @Public() @Get('catalogue-addresses') async publicAddresses(
    @Query() params: unknown,
  ) {
    const query = parse(
      z
        .object({
          q: z.string().trim().min(3).max(150),
          regionCode: regionCodeSchema.optional(),
          locality: z.string().trim().max(100).optional(),
        })
        .strict(),
      params,
    );
    const matches = (await this.suggestions.lookup(query, true)).slice(0, 12);
    return matches.map(({ formatted, locality, latitude, longitude }) => ({
      formatted,
      locality,
      latitude,
      longitude,
    }));
  }
  @Get('geocode') lookup(@Query() params: unknown) {
    return this.suggestions.lookup(params);
  }
  @Post('reverse-geocode')
  @HttpCode(200)
  reverseLookup(@Body() params: unknown) {
    return this.suggestions.reverse(params);
  }
}
@Module({
  controllers: [GeoController, RegionsController, TravelTimeController],
  providers: [
    Geo,
    AddressSuggestions,
    TravelAreas,
    { provide: Geocoder, useClass: HttpGeocoder },
    {
      provide: RegionCatalogue,
      useFactory: () =>
        new RegionCatalogue(
          loadRegionDocuments(join(__dirname, '../../config/regions')),
        ),
    },
  ],
  exports: [Geo, RegionCatalogue, Geocoder, TravelAreas],
})
export class GeoModule {}
