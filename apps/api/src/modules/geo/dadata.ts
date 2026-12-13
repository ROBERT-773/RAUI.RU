import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import {
  addressDistanceMeters,
  normalizeAddressText,
} from './offline-addresses';
import { RegionCatalogue, regionCodeSchema } from './regions';

const pointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const dadataRequest = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('suggest'),
      query: z.string().trim().min(3).max(300),
    })
    .strict(),
  pointSchema.extend({ mode: z.literal('reverse') }).strict(),
]);

const houseAddress = pointSchema.extend({
  formatted: z.string().trim().min(3).max(500),
  locality: z.string().trim().min(1).max(100),
  regionCode: regionCodeSchema,
  street: z.string().nullable(),
  house: z.string().min(1),
});
export const dadataResponse = z.array(houseAddress).max(10);

const optionalText = z.string().trim().nullish();
const suggestionSchema = z.object({
  value: z.string(),
  data: z.object({
    region: optionalText,
    region_kladr_id: optionalText,
    settlement: optionalText,
    city: optionalText,
    street_with_type: optionalText,
    house: optionalText,
    block_type: optionalText,
    block: optionalText,
    geo_lat: optionalText,
    geo_lon: optionalText,
    qc_geo: z.union([z.literal('0'), z.literal(0)]),
  }),
});
const providerResponse = z.object({
  suggestions: z.array(z.unknown()).max(10),
});
const reverseRadiusMeters = 50;

// DaData can use shorter regional names than the catalogue.
const regionAliases: Readonly<Record<string, string>> = {
  '14': 'sakha',
  '15': 'north_ossetia',
  '21': 'chuvashia',
  '86': 'khanty_mansi',
};

function regionKey(name: string) {
  return normalizeAddressText(name)
    .split(/[^\p{L}]+/u)
    .filter(
      (word) =>
        word &&
        ![
          'республика',
          'область',
          'край',
          'автономная',
          'автономный',
          'округ',
        ].includes(word),
    )
    .join(' ');
}

@Injectable()
export class DadataAddresses {
  constructor(private readonly regions: RegionCatalogue) {}

  async lookup(
    request: z.infer<typeof dadataRequest>,
  ): Promise<z.infer<typeof dadataResponse>> {
    const key = process.env.DADATA_API_KEY?.trim();
    if (!key)
      throw new ServiceUnavailableException('Address search unavailable');

    const reverse = request.mode === 'reverse';
    const endpoint = reverse ? 'geolocate/address' : 'suggest/address';
    const body = reverse
      ? {
          lat: request.latitude,
          lon: request.longitude,
          radius_meters: reverseRadiusMeters,
          count: 10,
        }
      : { query: request.query, count: 10, to_bound: { value: 'house' } };
    let suggestions: unknown[];
    try {
      const response = await fetch(
        'https://suggestions.dadata.ru/suggestions/api/4_1/rs/' + endpoint,
        {
          method: 'POST',
          headers: {
            Authorization: 'Token ' + key,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.timeout(3000),
        },
      );
      if (!response.ok) throw new Error('DaData request failed');
      ({ suggestions } = providerResponse.parse(await response.json()));
    } catch {
      throw new ServiceUnavailableException('Address search unavailable');
    }

    const catalogue = this.regions.list();
    const regionCodes = new Map(
      catalogue.map(({ name, code }) => [regionKey(name), code]),
    );
    const cities = new Set(
      catalogue.filter(({ type }) => type === 'city').map(({ code }) => code),
    );
    const addresses: z.infer<typeof dadataResponse> = [];
    for (const raw of suggestions) {
      const result = suggestionSchema.safeParse(raw);
      if (!result.success) continue;
      const { value, data } = result.data;
      if (!data.house || !data.region || !data.geo_lat || !data.geo_lon)
        continue;
      const regionCode =
        regionCodes.get(regionKey(data.region)) ??
        regionAliases[data.region_kladr_id?.slice(0, 2) ?? ''];
      if (!regionCode) continue;
      const address = houseAddress.safeParse({
        formatted: value,
        locality:
          data.settlement ||
          data.city ||
          (cities.has(regionCode) ? data.region : null),
        regionCode,
        street: data.street_with_type || null,
        house: [data.house, data.block_type, data.block]
          .filter(Boolean)
          .join(' '),
        latitude: Number(data.geo_lat),
        longitude: Number(data.geo_lon),
      });
      if (!address.success) continue;
      if (
        reverse &&
        addressDistanceMeters(request, address.data) > reverseRadiusMeters
      )
        continue;
      addresses.push(address.data);
    }
    return reverse
      ? addresses.sort(
          (a, b) =>
            addressDistanceMeters(request, a) -
            addressDistanceMeters(request, b),
        )
      : addresses;
  }
}
