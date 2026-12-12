import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../../common/security';
import { Database } from '../database/database';
import {
  normalizeAddressText,
  normalizeHouseNumber,
} from './offline-addresses';
import { regionCodeSchema } from './regions';

const maximumFloors = 200;
const minimumYear = 1000;
const maximumYear = 2200;
const matchRadiusMeters = 30;
const maximumCandidates = 100;
const regionNames = new Map([
  ['moscow', 'москва'],
  ['moscow_oblast', 'московская область'],
  ['saint_petersburg', 'санкт-петербург'],
  ['leningrad', 'ленинградская область'],
]);
const supportedRegionNames = new Set(regionNames.values());

export const houseInfoInput = z
  .object({
    address: z.string().trim().min(3).max(500),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    regionCode: regionCodeSchema,
  })
  .strict();

export const houseInfoResponse = z
  .object({
    floors: z.number().int().min(1).max(maximumFloors).optional(),
    building_year: z
      .number()
      .int()
      .min(minimumYear)
      .max(maximumYear)
      .optional(),
  })
  .strict();

const streetTypes = new Map([
  ['ул', 'улица'],
  ['улица', 'улица'],
  ['пер', 'переулок'],
  ['переулок', 'переулок'],
  ['пр-кт', 'проспект'],
  ['пр-т', 'проспект'],
  ['проспект', 'проспект'],
  ['наб', 'набережная'],
  ['набережная', 'набережная'],
  ['ш', 'шоссе'],
  ['шоссе', 'шоссе'],
  ['б-р', 'бульвар'],
  ['бульвар', 'бульвар'],
  ['пр-д', 'проезд'],
  ['проезд', 'проезд'],
  ['пл', 'площадь'],
  ['площадь', 'площадь'],
  ['аллея', 'аллея'],
  ['тупик', 'тупик'],
  ['тракт', 'тракт'],
  ['линия', 'линия'],
  ['дорога', 'дорога'],
]);

function streetWords(part: string) {
  return part.replaceAll('.', '').split(' ');
}

function isTypedStreet(part: string) {
  const words = streetWords(part);
  return streetTypes.has(words[0]!) || streetTypes.has(words.at(-1)!);
}

function normalizeStreet(part: string) {
  const words = streetWords(part);
  const type = streetTypes.get(words[0]!);
  if (type && words.length > 1) return [...words.slice(1), type].join(' ');
  const last = streetTypes.get(words.at(-1)!);
  if (last && words.length > 1) return [...words.slice(0, -1), last].join(' ');
  return words.join(' ');
}

function normalizeLocality(part: string) {
  return part.replace(
    /^(?:город|г\.?|поселок|пос\.?|п\.?|деревня|дер\.?|д\.?|село|с\.?)\s+(?=\p{L})/u,
    '',
  );
}

function parseBuilding(address: string, region: string) {
  const normalized = normalizeAddressText(address)
    .replace(/[\u2010-\u2012]/gu, '-')
    .replace(
      /,\s*(?=(?:(?:корпус|корп\.?|к\.?|строение|стр\.?|с\.?)\s*(?:\d|[а-яa-z](?=\s*(?:,|$)))|(?:литера|лит\.)\s*[а-яa-z]))/gu,
      ' ',
    );
  const parts = normalized
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== 'россия' && part !== 'российская федерация');
  if (parts.length < 2 || parts.some((part) => !part)) return undefined;
  const house = normalizeHouseNumber(parts.at(-1)!);
  const beforeHouse = parts.at(-2)!;
  if (!house || !/\p{L}/u.test(beforeHouse)) return undefined;
  const streetless =
    region.endsWith('область') &&
    (parts.length === 2 ||
      (parts.length === 3 && normalizeLocality(parts[0]!) === region)) &&
    !isTypedStreet(beforeHouse);
  const street = streetless ? '' : normalizeStreet(beforeHouse);
  const area = parts.slice(0, streetless ? -1 : -2).map(normalizeLocality);
  if (area.some((part) => supportedRegionNames.has(part) && part !== region))
    return undefined;
  const localityParts = area.filter((part) => part !== region);
  if (!localityParts.length && !area.includes(region)) return undefined;
  if (!localityParts.length && region.endsWith('область')) return undefined;
  return {
    canonical: [
      region,
      ...localityParts,
      ...(street ? [street] : []),
      house,
    ].join(', '),
    locality: localityParts.at(-1) ?? region,
    explicitRegion: area.includes(region),
    street,
    house,
  };
}

type HouseCandidate = {
  address: string;
  floors: number | null;
  year: number | null;
  hasCoordinates: boolean;
  nearby: boolean;
};

@Injectable()
export class HouseInfo {
  constructor(private readonly db: Database) {}

  async lookup(params: unknown): Promise<z.infer<typeof houseInfoResponse>> {
    const input = parse(houseInfoInput, params);
    const region = regionNames.get(input.regionCode);
    if (!region) return {};
    const building = parseBuilding(input.address, region);
    if (!building) return {};

    const rows = await this.db.rows<HouseCandidate>(
      `WITH origin AS (
        SELECT ST_SetSRID(ST_MakePoint($2::double precision,$3::double precision),4326)::geography AS point
      )
      SELECT address, floors, year, coordinates IS NOT NULL AS "hasCoordinates",
        COALESCE(ST_DWithin(coordinates, origin.point, $4), false) AS nearby
      FROM house_info CROSS JOIN origin
      WHERE regexp_replace(regexp_replace(
        replace(lower(translate(normalize(btrim(address), NFKC),
          'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеежзийклмнопрстуфхцчшщъыьэюя')), 'ё', 'е'),
        '[[:space:]]*,[[:space:]]*', ', ', 'g'), '[[:space:]]+', ' ', 'g') = $1
        OR ST_DWithin(coordinates, origin.point, $4)
      LIMIT $5`,
      [
        building.canonical,
        input.longitude,
        input.latitude,
        matchRadiusMeters,
        maximumCandidates + 1,
      ],
    );
    if (rows.length > maximumCandidates) return {};
    const matches = rows.filter((row) => {
      const candidate = parseBuilding(row.address, region);
      if (!candidate?.explicitRegion) return false;
      if (candidate.canonical === building.canonical)
        return !row.hasCoordinates || row.nearby;
      return (
        row.nearby &&
        Boolean(building.street) &&
        candidate.locality === building.locality &&
        candidate.street === building.street &&
        candidate.house === building.house
      );
    });
    if (matches.length !== 1) return {};
    const { floors, year } = matches[0]!;
    return {
      ...(floors !== null && { floors }),
      ...(year !== null &&
        year <= new Date().getUTCFullYear() && { building_year: year }),
    };
  }
}

@Controller('v1/geo')
export class HouseInfoController {
  constructor(private readonly houseInfo: HouseInfo) {}

  @Post('house-info')
  @HttpCode(200)
  lookup(@Body() params: unknown) {
    return this.houseInfo.lookup(params);
  }
}
