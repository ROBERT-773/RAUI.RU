import { z } from 'zod';
import { nearbySchema } from './nearby';
import { travelTimeSchema } from '../geo/travel-time';
import { ruralNode } from './rural-catalog';
import { regionCodeSchema } from '../geo/regions';
import { uuid } from '../../common/security';
const range = z
  .object({
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
  })
  .strict()
  .refine(
    (v) => v.min === undefined || v.max === undefined || v.min <= v.max,
    'Invalid range',
  );
const existingAttributeFilters = [
  'rooms',
  'room_layout',
  'area',
  'land_area',
  'floor',
  'floors',
  'building_year',
  'building_type',
  'renovation',
  'bathroom',
  'balcony',
  'loggia',
  'ceiling_height',
  'elevator',
  'parking',
  'furniture',
  'kitchen_furniture',
  'room_furniture',
  'dishwasher',
  'equipment',
  'mortgage',
  'market',
  'metro',
  'metro_walk_minutes',
  'kitchen_area',
  'living_area',
  'passenger_elevators',
  'freight_elevators',
  'separate_bathrooms',
  'combined_bathrooms',
  'internet',
  'air_conditioning',
  'refrigerator',
  'washing_machine',
  'television',
  'okrug',
  'highway',
  'highway_distance',
  'rent_deposit',
  'rent_commission',
  'utilities_included',
  'guest_capacity',
  'rental_available_from',
  'rental_available_until',
  'rental_minimum_nights',
  'allows_children',
  'allows_pets',
  'allows_smoking',
  'separate_entrance',
  'commercial_property_type',
  'commercial_building_class',
  'commercial_finish',
] as const;
const confirmedAttributeFilterSchema = {
  window_view: z.string().min(1).max(150),
  land_status: z.string().min(1).max(150),
  electricity: z.boolean(),
  gas_supply: z.boolean(),
  water_supply: z.boolean(),
  sewerage: z.boolean(),
  heating: z.boolean(),
};
export const attributeFilters = [
  ...existingAttributeFilters,
  ...(Object.keys(confirmedAttributeFilterSchema) as ConfirmedAttributeCode[]),
] as const;
type ConfirmedAttributeCode = keyof typeof confirmedAttributeFilterSchema;
export function isConfirmedAttributeFilter(
  key: string,
): key is ConfirmedAttributeCode {
  return Object.hasOwn(confirmedAttributeFilterSchema, key);
}
const attributes = z
  .partialRecord(
    z.enum(attributeFilters),
    z.union([range, z.string().max(150), z.boolean()]),
  )
  .superRefine((values, ctx) => {
    for (const [key, value] of Object.entries(values)) {
      if (
        isConfirmedAttributeFilter(key) &&
        !confirmedAttributeFilterSchema[key].safeParse(value).success
      )
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Invalid property filter',
        });
    }
  });
const prepayment = z.enum([
  'Без предоплаты',
  '1 месяц',
  '2 месяца',
  '3 месяца и более',
]);
export const searchSchema = z
  .object({
    travelTime: travelTimeSchema.optional(),
    nearby: nearbySchema.optional(),
    ruralPath: z
      .string()
      .max(400)
      .refine((key) => Boolean(ruralNode(key)), 'Unknown countryside area')
      .optional(),
    q: z.string().trim().max(200).default(''),
    category: z.string().max(40).optional(),
    dealType: z.enum(['sale', 'long_rent', 'short_rent']).optional(),
    saleType: z
      .enum(['direct', 'alternative'])
      .optional()
      .describe('Active when dealType is sale.'),
    prepayment: prepayment
      .optional()
      .describe('Active when dealType is long_rent.'),
    hasPhotos: z
      .boolean()
      .optional()
      .describe(
        'True limits results to listings with a public photo. False and omission do not filter.',
      ),
    price: range.optional(),
    pricePerM2: range.optional(),
    regionCode: regionCodeSchema.optional(),
    metroStations: z
      .array(z.string().trim().min(1).max(150))
      .min(1)
      .max(300)
      .transform((names) => [...new Set(names)].sort())
      .optional(),
    locality: z.string().max(150).optional(),
    district: z.string().max(150).optional(),
    districts: z
      .array(z.string().trim().min(1).max(150))
      .min(1)
      .max(150)
      .transform((names) => [...new Set(names)].sort())
      .optional(),
    sellerType: z
      .enum(['owner', 'agent', 'agency', 'developer', 'admin'])
      .optional(),
    developerId: uuid.optional(),
    complexId: uuid.optional(),
    sourceType: z
      .enum(['direct', 'agency', 'developer', 'feed', 'api'])
      .optional(),
    publishedAfter: z.iso.datetime().optional(),
    attributes: attributes.default({}),
    sort: z
      .enum([
        'relevance',
        'newest',
        'oldest',
        'price_asc',
        'price_desc',
        'price_m2_asc',
        'price_m2_desc',
        'area_desc',
        'metro_walk_asc',
        'street_asc',
      ])
      .default('relevance'),
    limit: z.number().int().min(1).max(50).default(20),
    cursor: z.string().max(4000).optional(),
    bounds: z
      .tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
      ])
      .refine(
        (b) => b[0] < b[2] && b[1] < b[3],
        'Bounds must not cross antimeridian',
      )
      .optional(),
    polygon: z
      .array(
        z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
      )
      .min(4)
      .max(100)
      .refine(
        (p) => p[0]?.[0] === p.at(-1)?.[0] && p[0]?.[1] === p.at(-1)?.[1],
        'Close polygon',
      )
      .optional(),
  })
  .strict();
export type SearchInput = z.infer<typeof searchSchema>;
export function selectedDealTerms(input: SearchInput) {
  return {
    saleType: input.dealType === 'sale' ? input.saleType : undefined,
    prepayment: input.dealType === 'long_rent' ? input.prepayment : undefined,
  };
}
export const projectLookupQuery = z.strictObject({
  kind: z.enum(['developer', 'complex']),
  q: z.string().trim().max(100).default(''),
  regionCode: regionCodeSchema.optional(),
  developerId: uuid.optional(),
  id: uuid.optional(),
});
export function districtSelection(input: SearchInput) {
  if (!input.districts) return undefined;
  const names = [
    ...input.districts,
    ...(input.district ? [input.district] : []),
  ];
  // Historical feed addresses spell e.g. «Соколиная гора» or «Теплый Стан».
  const spellings = names.flatMap((name) => {
    const lowerSecond = name.replace(/ ([А-ЯЁ])/gu, (letter) =>
      letter.toLocaleLowerCase('ru'),
    );
    return [
      name,
      lowerSecond,
      ...[name, lowerSecond].map((text) =>
        text.replace(/ё/gu, 'е').replace(/Ё/gu, 'Е'),
      ),
    ];
  });
  return [...new Set(spellings)].sort();
}
export function indexQuery(input: SearchInput) {
  const { saleType, prepayment } = selectedDealTerms(input);
  const filter: unknown[] = [
    { exists: { field: 'location' } },
    { range: { published_at: { gt: 'now-720h' } } },
  ];
  for (const [key, value] of Object.entries({
    category: input.category,
    deal_type: input.dealType,
    sale_type: saleType,
    prepayment,
    has_photos: input.hasPhotos === true ? true : undefined,
    region_code: input.regionCode,
    locality: input.locality,
    district: input.districts ? undefined : input.district,
    seller_type: input.sellerType,
    developer_id: input.developerId,
    complex_id: input.complexId,
    source_type: input.sourceType,
  }))
    if (value !== undefined) filter.push({ term: { [key]: value } });
  const districts = districtSelection(input);
  if (districts) filter.push({ terms: { district: districts } });
  for (const [key, value] of Object.entries({
    price: input.price,
    price_per_m2: input.pricePerM2,
  }))
    if (value)
      filter.push({
        range: {
          [key]: {
            ...(value.min !== undefined ? { gte: value.min } : {}),
            ...(value.max !== undefined ? { lte: value.max } : {}),
          },
        },
      });
  if (input.publishedAfter)
    filter.push({ range: { published_at: { gte: input.publishedAfter } } });
  if (input.metroStations)
    filter.push({
      nested: {
        path: 'attributes',
        query: {
          bool: {
            filter: [
              { term: { 'attributes.code': 'metro' } },
              { terms: { 'attributes.keyword': input.metroStations } },
            ],
          },
        },
      },
    });
  for (const [key, value] of Object.entries(input.attributes)) {
    if (key === 'metro' && input.metroStations) continue;
    const typed =
      typeof value === 'object'
        ? 'number'
        : typeof value === 'boolean'
          ? 'boolean'
          : 'keyword';
    const clause =
      typeof value === 'object'
        ? {
            range: {
              ['attributes.' + typed]: {
                ...(value.min !== undefined ? { gte: value.min } : {}),
                ...(value.max !== undefined ? { lte: value.max } : {}),
              },
            },
          }
        : { term: { ['attributes.' + typed]: value } };
    filter.push({
      nested: {
        path: 'attributes',
        query: {
          bool: { filter: [{ term: { 'attributes.code': key } }, clause] },
        },
      },
    });
  }
  if (input.nearby) {
    const { latitude: lat, longitude: lon, radiusMeters } = input.nearby;
    // OpenSearch uses a sphere. Keep boundary candidates for the live WGS84 distance check.
    filter.push({
      geo_distance: {
        distance: Math.ceil(radiusMeters * 1.01) + 'm',
        location: { lat, lon },
      },
    });
  }
  if (input.bounds) {
    const [west, south, east, north] = input.bounds;
    filter.push({
      geo_bounding_box: {
        location: {
          top_left: { lon: west, lat: north },
          bottom_right: { lon: east, lat: south },
        },
      },
    });
  }
  if (input.polygon)
    filter.push({
      geo_polygon: {
        location: { points: input.polygon.map(([lon, lat]) => ({ lon, lat })) },
      },
    });
  if (!input.q) return { bool: { filter, must: [{ match_all: {} }] } };
  const text = {
    query: input.q,
    fields: ['address^4', 'title^3', 'description'],
  };
  return {
    bool: {
      filter,
      minimum_should_match: 1,
      should: [
        // An object type in the title and a street in the address may form one query.
        {
          multi_match: {
            query: input.q,
            fields: ['address^4', 'title^3'],
            type: 'cross_fields',
            operator: 'and',
            boost: 4,
          },
        },
        { multi_match: { ...text, type: 'cross_fields', operator: 'and' } },
        { multi_match: { ...text, fuzziness: 'AUTO', operator: 'and' } },
        {
          multi_match: {
            query: input.q,
            type: 'phrase',
            fields: ['address^8', 'title^5'],
          },
        },
      ],
    },
  };
}
export function effectiveSort(input: SearchInput): SearchInput['sort'] {
  return input.sort === 'relevance' && !input.q ? 'newest' : input.sort;
}

const sortFields = {
  newest: ['published_at', 'desc'],
  oldest: ['published_at', 'asc'],
  price_asc: ['price', 'asc'],
  price_desc: ['price', 'desc'],
  price_m2_asc: ['price_per_m2', 'asc'],
  price_m2_desc: ['price_per_m2', 'desc'],
  area_desc: ['area', 'desc'],
  metro_walk_asc: ['attributes.number', 'asc'],
  street_asc: ['street_sort', 'asc'],
} as const satisfies Record<
  Exclude<SearchInput['sort'], 'relevance'>,
  readonly [string, 'asc' | 'desc']
>;

const bonusNewestSort = `
  long publishedAt = doc['published_at'].value.toInstant().toEpochMilli();
  if (!doc.containsKey('bonus_bumped_at') || doc['bonus_bumped_at'].size() == 0) {
    return publishedAt;
  }
  return Math.max(publishedAt, doc['bonus_bumped_at'].value.toInstant().toEpochMilli());
`;

export function sortSpec(sort: SearchInput['sort'], includeBonusBumps = false) {
  if (sort === 'relevance') {
    return [
      { _score: 'desc' },
      { published_at: { order: 'desc', missing: '_last' } },
      { id: 'asc' },
    ];
  }
  if (sort === 'newest' && includeBonusBumps) {
    return [
      {
        _script: {
          type: 'number',
          order: 'desc',
          script: { lang: 'painless', source: bonusNewestSort },
        },
      },
      { id: 'asc' },
    ];
  }
  const [field, order] = sortFields[sort];
  return [
    {
      [field]: {
        order,
        missing: '_last',
        ...(sort === 'street_asc' && { unmapped_type: 'keyword' }),
        ...(sort === 'metro_walk_asc' && {
          nested: {
            path: 'attributes',
            filter: { term: { 'attributes.code': 'metro_walk_minutes' } },
          },
        }),
      },
    },
    { id: 'asc' },
  ];
}
