import { z } from 'zod';
import {
  maxGeoAreas,
  maxSearchDistricts,
  normalizeGeoAreas,
  type SearchGeoArea,
} from '@raui/types/product';
import { regionCodeSchema, type RegionCatalogue } from '../geo/regions';

// An unqualified town name in a single region can be stored with its
// settlement type. Query exact values, never a substring or a wildcard.
// Fully qualified names, district pairs and unscoped requests stay exact.
const townPrefixes = [
  'пгт ',
  'ПГТ ',
  'пгт. ',
  'п.г.т. ',
  'посёлок городского типа ',
  'поселок городского типа ',
];
export function localityAlternatives({
  locality,
  regionCode,
  district,
  districts,
}: {
  locality?: string | undefined;
  regionCode?: string | undefined;
  district?: string | undefined;
  districts?: readonly string[] | undefined;
}): string[] | undefined {
  if (!regionCode || !locality || district || districts?.length) return;
  const name = locality.trim().replace(/\s+/gu, ' ');
  if (
    !name ||
    townPrefixes.some((prefix) => name.toLowerCase().startsWith(prefix))
  )
    return;
  const title = name
    .toLocaleLowerCase('ru')
    .replace(/(^|[ -])[а-яё]/gu, (value) => value.toLocaleUpperCase('ru'));
  return [
    ...new Set([
      locality,
      name,
      title,
      ...townPrefixes.flatMap((prefix) => [prefix + name, prefix + title]),
    ]),
  ];
}

const districtText = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[^\p{Cc}]+$/u);
const searchDistrict = z.strictObject({
  locality: districtText,
  district: districtText,
});
const searchGeoArea = z.strictObject({
  regionCode: regionCodeSchema,
  districts: z.array(searchDistrict).min(1).max(maxSearchDistricts).optional(),
});

export const geoAreasSchema = z
  .array(searchGeoArea)
  .min(1)
  .max(maxGeoAreas)
  .refine(
    (areas) =>
      areas.reduce((total, area) => total + (area.districts?.length ?? 0), 0) <=
      maxSearchDistricts,
    'Select at most 32 district pairs',
  )
  .transform(normalizeGeoAreas)
  .describe(
    'Matches any selected region. A region without district pairs matches the whole region. A pair matches the same locality and district. At most 32 pairs in total. Mutually exclusive with regionCode, locality, district and districts.',
  );

export const legacyGeographyKeys = [
  'regionCode',
  'locality',
  'district',
  'districts',
] as const;

export function assertSearchRegions(
  regions: Pick<RegionCatalogue, 'assertConfigured'>,
  definition: {
    regionCode?: string | undefined;
    geoAreas?: SearchGeoArea[] | undefined;
  },
) {
  if (definition.regionCode) regions.assertConfigured(definition.regionCode);
  for (const { regionCode } of definition.geoAreas ?? [])
    regions.assertConfigured(regionCode);
}

export function geoAreaIndexFilter(areas: SearchGeoArea[]) {
  return {
    bool: {
      minimum_should_match: 1,
      should: areas.map(({ regionCode, districts }) => {
        const region = { term: { region_code: regionCode } };
        if (!districts) return region;
        return {
          bool: {
            filter: [region],
            minimum_should_match: 1,
            should: districts.map(({ locality, district }) => ({
              bool: {
                filter: [{ term: { locality } }, { term: { district } }],
              },
            })),
          },
        };
      }),
    },
  };
}

export function geoAreaSql(
  areas: SearchGeoArea[],
  param: (value: string) => string,
) {
  const groups = areas.map(({ regionCode, districts }) => {
    const region = 'v.region_code=' + param(regionCode);
    if (!districts) return region;
    const pairs = districts.map(
      ({ locality, district }) =>
        '(v.locality=' +
        param(locality) +
        ' AND v.district=' +
        param(district) +
        ')',
    );
    return '(' + region + ' AND (' + pairs.join(' OR ') + '))';
  });
  return '(' + groups.join(' OR ') + ')';
}

const locationQuery = {
  q: z.string().trim().max(100).default(''),
  locality: z.string().trim().max(150).optional(),
};

export const locationLookupQuery = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['city', 'metro']),
    regionCode: regionCodeSchema.optional(),
    ...locationQuery,
  }),
  z.strictObject({
    kind: z.literal('district'),
    regionCode: regionCodeSchema,
    q: z
      .string()
      .trim()
      .max(100)
      .regex(/^[^\p{Cc}]*$/u)
      .default(''),
    locality: districtText.optional(),
  }),
]);

export const districtLookupItem = searchDistrict.extend({
  regionCode: regionCodeSchema,
});
