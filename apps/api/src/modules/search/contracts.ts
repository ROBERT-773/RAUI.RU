import { z } from 'zod';
import { nearbySchema } from './nearby';
import { travelTimeSchema } from '../geo/travel-time';
import { ruralNode } from './rural-catalog';
import {
  geoAreaIndexFilter,
  geoAreasSchema,
  legacyGeographyKeys,
  localityAlternatives,
} from './geography';
import { regionCodeSchema } from '../geo/regions';
import { uuid } from '../../common/security';
import { longRentDurationSchema } from '../../common/long-rent-duration';
import { commercialLeaseTypeSchema } from '../../common/commercial-lease-type';
import {
  commercialInfrastructureCode,
  commercialOfficeAttributeSchemas,
  commercialOfficeEnumSchemas,
} from '../../common/commercial-office-attributes';
import {
  availableCountryGasSources,
  countryBedroomCount,
  countryGasCategories,
  countryGasSource,
  countryHouseAttributeSchemas,
  countryHouseCategories,
} from '../../common/country-property-attributes';
import {
  newBuildFinishSchema,
  newBuildSaleContractSchema,
  newBuildYearSchema,
} from '../../common/new-build-facts';
import {
  isRoomAttribute,
  roomAttributeSchemas,
} from '../../common/room-attributes';
import {
  isParkingEnumAttribute,
  parkingEnumSchemas,
} from '../../common/parking-attributes';
import {
  accessibilitySearchCodes,
  apartmentAccessibilityCategories,
  houseOffers,
  longRentDurationCategories,
  maxRentalMoveInBudget,
  rentalBudgetCategories,
  rentalPrepayments,
  roomAttributeCodes,
  supportsAccessibilitySearch,
  supportsCommercialLeaseType,
  supportsHouseOffer,
  supportsLongRentDuration,
  supportsNewBuildSearch,
  supportsRentalBudgetSearch,
} from '@raui/types/product';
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
const annualCommercialRentRange = z
  .strictObject({
    min: z.number().finite().nonnegative().optional(),
    max: z.number().finite().nonnegative().optional(),
  })
  .refine(
    ({ min, max }) => min !== undefined || max !== undefined,
    'Annual rate requires a bound',
  )
  .refine(
    ({ min, max }) => min === undefined || max === undefined || min <= max,
    'Invalid range',
  )
  .meta({ anyOf: [{ required: ['min'] }, { required: ['max'] }] });
const selectedRoomCounts = z.strictObject({
  in: z
    .array(roomAttributeSchemas.rooms_in_apartment)
    .min(1)
    .max(150)
    .transform((counts) => [...new Set(counts)].sort((a, b) => a - b)),
});
const countryEnumSchemas = {
  country_house_material: countryHouseAttributeSchemas.country_house_material,
  country_heating_type: countryHouseAttributeSchemas.country_heating_type,
};
const parkingSelectionLimit = 3;
const selectedEnumValues = z.strictObject({
  in: z
    .array(z.string().max(150))
    .min(1)
    .max(
      Math.max(
        parkingSelectionLimit,
        ...Object.values(countryEnumSchemas).map(
          (schema) => schema.options.length,
        ),
      ),
    ),
});

function exactOrSelectedEnumValue(schema: z.ZodType<string>, limit: number) {
  return z.union([
    schema,
    z.strictObject({ in: z.array(schema).min(1).max(limit) }),
  ]);
}

export function isEnumSearchAttribute(key: string) {
  return (
    isParkingEnumAttribute(key) ||
    Object.hasOwn(countryEnumSchemas, key) ||
    Object.hasOwn(commercialOfficeEnumSchemas, key)
  );
}

const commercialOfficeFilters = {
  ...commercialOfficeAttributeSchemas,
  commercial_building_use: exactOrSelectedEnumValue(
    commercialOfficeEnumSchemas.commercial_building_use,
    commercialOfficeEnumSchemas.commercial_building_use.options.length,
  ),
  commercial_access: exactOrSelectedEnumValue(
    commercialOfficeEnumSchemas.commercial_access,
    commercialOfficeEnumSchemas.commercial_access.options.length,
  ),
};

const parkingFilters = {
  parking_unit_type: exactOrSelectedEnumValue(
    parkingEnumSchemas.parking_unit_type,
    parkingSelectionLimit,
  ),
  parking_facility_type: exactOrSelectedEnumValue(
    parkingEnumSchemas.parking_facility_type,
    parkingSelectionLimit,
  ),
  parking_status: exactOrSelectedEnumValue(
    parkingEnumSchemas.parking_status,
    parkingSelectionLimit,
  ),
  fire_suppression: z.boolean(),
};

const roomCountRange = range.refine(
  ({ min, max }) =>
    [min, max].some((value) => value !== undefined) &&
    [min, max].every(
      (value) =>
        value === undefined ||
        roomAttributeSchemas.rooms_in_apartment.safeParse(value).success,
    ),
);
const roomAreaRange = range.refine(
  ({ min, max }) =>
    [min, max].some((value) => value !== undefined) &&
    [min, max].every(
      (value) =>
        value === undefined ||
        roomAttributeSchemas.room_area.safeParse(value).success,
    ),
);
const roomSearchAttributeSchemas = {
  rooms_in_apartment: z
    .union([selectedRoomCounts, roomCountRange])
    .describe(
      'For room search. Select exact apartment room counts with in, or use min and max.',
    ),
  rooms_for_rent: roomCountRange.describe('For long-term room rental search.'),
  room_area: roomAreaRange.describe(
    'Explicit room area in square metres for room search.',
  ),
};
const existingAttributeFilters = [
  'rooms',
  'room_layout',
  'area',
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
  'metro_transit_minutes',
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
const countryBedroomRange = z
  .strictObject({
    min: countryBedroomCount.optional(),
    max: countryBedroomCount.optional(),
  })
  .refine(
    ({ min, max }) => min !== undefined || max !== undefined,
    'Bedroom range requires a bound',
  )
  .refine(
    ({ min, max }) => min === undefined || max === undefined || min <= max,
    'Invalid bedroom range',
  )
  .meta({ anyOf: [{ required: ['min'] }, { required: ['max'] }] });
const countryHouseFilters = {
  ...countryHouseAttributeSchemas,
  country_house_material: exactOrSelectedEnumValue(
    countryEnumSchemas.country_house_material,
    countryEnumSchemas.country_house_material.options.length,
  ),
  country_heating_type: exactOrSelectedEnumValue(
    countryEnumSchemas.country_heating_type,
    countryEnumSchemas.country_heating_type.options.length,
  ),
  country_bedroom_count: countryBedroomRange,
  bathhouse: z.boolean(),
  swimming_pool: z.boolean(),
  terrace: z.boolean(),
  country_house_use: z.enum(['seasonal', 'permanent']),
};
const availableAccessibilityFeature = z.literal(true);
const accessibilityFilters = Object.fromEntries(
  accessibilitySearchCodes.map((code) => [code, availableAccessibilityFeature]),
) as Record<
  (typeof accessibilitySearchCodes)[number],
  typeof availableAccessibilityFeature
>;
const saleAttributeFilters = {
  land_area: range,
  land_status: z.string().min(1).max(150),
  automatic_gates: z.boolean(),
};
const confirmedAttributeFilterSchema = {
  window_view: z.string().min(1).max(150),
  ...saleAttributeFilters,
  electricity: z.boolean(),
  gas_supply: z.boolean(),
  water_supply: z.boolean(),
  sewerage: z.boolean(),
  heating: z.boolean(),
  ...countryHouseFilters,
  country_gas_source: countryGasSource,
  ...parkingFilters,
  ...commercialOfficeFilters,
  ...accessibilityFilters,
};
export const attributeFilters = [
  ...existingAttributeFilters,
  ...(Object.keys(confirmedAttributeFilterSchema) as ConfirmedAttributeCode[]),
  ...roomAttributeCodes,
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
    z.union([
      range,
      selectedRoomCounts,
      selectedEnumValues,
      z.string().max(150),
      z.boolean(),
    ]),
  )
  .superRefine((values, ctx) => {
    for (const [key, value] of Object.entries(values)) {
      const schema = isRoomAttribute(key)
        ? roomSearchAttributeSchemas[key]
        : isConfirmedAttributeFilter(key)
          ? confirmedAttributeFilterSchema[key]
          : undefined;
      if (
        schema
          ? !schema.safeParse(value).success
          : typeof value === 'object' && 'in' in value
      )
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Invalid property filter',
        });
    }
  })
  .transform((values) => {
    for (const key of Object.keys(values) as (keyof typeof values)[]) {
      const value = values[key];
      if (
        typeof value === 'object' &&
        'in' in value &&
        isEnumSearchAttribute(key)
      )
        values[key] = { in: [...new Set(value.in as string[])].sort() };
    }
    return values;
  })
  .meta({
    properties: Object.fromEntries(
      Object.entries({
        ...roomSearchAttributeSchemas,
        ...saleAttributeFilters,
        ...countryHouseFilters,
        country_gas_source: countryGasSource,
        ...parkingFilters,
        ...commercialOfficeFilters,
        ...accessibilityFilters,
      }).map(([code, schema]) => [
        code,
        z.toJSONSchema(schema, { io: 'input' }),
      ]),
    ),
  });
const prepayment = z.enum(rentalPrepayments);
export const apartmentsForSaleCategories = [
  'apartment',
  'new_build',
  'secondary',
] as const;
const newBuildCompletionSchema = z
  .strictObject({
    completed: z.literal(true).optional(),
    years: z
      .array(newBuildYearSchema)
      .min(1)
      .max(25)
      .transform((years) => [...new Set(years)].sort((a, b) => a - b))
      .optional(),
    fromYear: newBuildYearSchema.optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    'Choose a completion option',
  );
const searchObject = z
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
    categoryGroup: z
      .literal('apartments_for_sale')
      .optional()
      .describe(
        'Matches apartment, new_build and secondary. Requires dealType sale and no exact category.',
      ),
    dealType: z.enum(['sale', 'long_rent', 'short_rent']).optional(),
    countryGasAvailable: z
      .literal(true)
      .optional()
      .describe(
        'Matches a gas connection, an available connection or a gas holder.',
      ),
    houseOffer: z
      .enum(houseOffers)
      .optional()
      .describe(
        'Matches a whole house or a part in house sales and long-term rentals.',
      ),
    saleType: z
      .enum(['direct', 'alternative'])
      .optional()
      .describe('Active when dealType is sale.'),
    prepayment: prepayment
      .optional()
      .describe('Active when dealType is long_rent.'),
    moveInMax: z
      .number()
      .int()
      .positive()
      .max(maxRentalMoveInBudget)
      .optional()
      .describe(
        'Maximum rubles at move-in for long-term housing. Includes exact prepaid rent, deposit and tenant commission. Incomplete costs are excluded.',
      ),
    noCommission: z
      .boolean()
      .optional()
      .describe(
        'True requires an explicit zero fee or owner-paid commission for long-term housing. False and omission do not filter.',
      ),
    longRentDuration: longRentDurationSchema
      .optional()
      .describe(
        'Exact residential lease duration. Requires dealType long_rent. Listings without a duration are excluded.',
      ),
    newBuildCompletion: newBuildCompletionSchema
      .optional()
      .describe(
        'Matches completed buildings and/or any selected planned year, including years from fromYear. Only for primary-market sales.',
      ),
    newBuildFinishes: z
      .array(newBuildFinishSchema)
      .min(1)
      .max(4)
      .transform((finishes) => [...new Set(finishes)].sort())
      .optional()
      .describe('Matches any selected finish for a primary-market sale.'),
    newBuildSaleContracts: z
      .array(newBuildSaleContractSchema)
      .min(1)
      .max(newBuildSaleContractSchema.options.length)
      .transform((contracts) => [...new Set(contracts)].sort())
      .optional()
      .describe('Matches any selected contract for a primary-market sale.'),
    hasPhotos: z
      .boolean()
      .optional()
      .describe(
        'True limits results to listings with a public photo. False and omission do not filter.',
      ),
    price: range.optional(),
    pricePerM2: range.optional(),
    commercialRentPricePerM2Year: annualCommercialRentRange
      .optional()
      .describe(
        'Commercial long-term rent in RUB per square metre per year. Excludes explicitly classified coworking offers.',
      ),
    commercialLeaseTypes: z
      .array(commercialLeaseTypeSchema)
      .min(1)
      .max(commercialLeaseTypeSchema.options.length)
      .transform((values) => [...new Set(values)].sort())
      .optional()
      .describe(
        'Matches any declared lease type for long-term commercial rentals.',
      ),
    commercialInfrastructure: z
      .array(commercialInfrastructureCode)
      .min(1)
      .max(commercialInfrastructureCode.options.length)
      .transform((values) => [...new Set(values)].sort())
      .optional()
      .describe(
        'Matches a commercial offer with at least one selected amenity.',
      ),
    regionCode: regionCodeSchema.optional(),
    geoAreas: geoAreasSchema.optional(),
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
function allowsCategoryGroup({
  categoryGroup,
  dealType,
  category,
}: z.infer<typeof searchObject>) {
  return (
    categoryGroup === undefined ||
    (dealType === 'sale' && category === undefined)
  );
}
function rentalBudgetScope(input: z.infer<typeof searchObject>) {
  return supportsRentalBudgetSearch(
    input.dealType,
    input.category,
    input.categoryGroup,
  );
}
function allowsMoveInMax(input: z.infer<typeof searchObject>) {
  return input.moveInMax === undefined || rentalBudgetScope(input);
}
function allowsNoCommission(input: z.infer<typeof searchObject>) {
  return input.noCommission !== true || rentalBudgetScope(input);
}
function allowsLongRentDuration({
  longRentDuration,
  dealType,
  category,
}: z.infer<typeof searchObject>) {
  return (
    longRentDuration === undefined ||
    (dealType === 'long_rent' &&
      (category === undefined || supportsLongRentDuration(category)))
  );
}
function allowsAnnualCommercialRent({
  commercialRentPricePerM2Year,
  dealType,
  category,
}: z.infer<typeof searchObject>) {
  return (
    commercialRentPricePerM2Year === undefined ||
    (category === 'commercial' && dealType === 'long_rent')
  );
}
function allowsRoomFilters({
  attributes,
  category,
  dealType,
}: z.infer<typeof searchObject>) {
  return Object.keys(attributes).every(
    (code) =>
      !isRoomAttribute(code) ||
      (category === 'room' &&
        (code !== 'rooms_for_rent' || dealType === 'long_rent')),
  );
}
function allowsNewBuildFilters(input: z.infer<typeof searchObject>) {
  return (
    (input.newBuildCompletion === undefined &&
      input.newBuildFinishes === undefined &&
      input.newBuildSaleContracts === undefined) ||
    supportsNewBuildSearch(input)
  );
}
function allowsHouseOffer({
  houseOffer,
  dealType,
  category,
}: z.infer<typeof searchObject>) {
  return houseOffer === undefined || supportsHouseOffer(dealType, category);
}
function allowsCountryHouseFilters({
  category,
  attributes,
}: z.infer<typeof searchObject>) {
  return (
    countryHouseCategories.some((code) => code === category) ||
    !Object.keys(attributes).some((code) =>
      Object.hasOwn(countryHouseFilters, code),
    )
  );
}
function allowsCountryGasFilter({
  category,
  attributes,
  countryGasAvailable,
}: z.infer<typeof searchObject>) {
  return (
    (attributes.country_gas_source === undefined &&
      countryGasAvailable === undefined) ||
    countryGasCategories.some((code) => code === category)
  );
}
function allowsAccessibilityFilters({
  category,
  categoryGroup,
  attributes,
}: z.infer<typeof searchObject>) {
  return (
    supportsAccessibilitySearch(category, categoryGroup) ||
    accessibilitySearchCodes.every((code) => attributes[code] === undefined)
  );
}
function allowsParkingFilters({
  category,
  attributes,
}: z.infer<typeof searchObject>) {
  return (
    category === 'parking' ||
    !Object.keys(attributes).some((code) => Object.hasOwn(parkingFilters, code))
  );
}
function allowsCommercialLeaseTypes({
  commercialLeaseTypes,
  category,
  dealType,
}: z.infer<typeof searchObject>) {
  return (
    commercialLeaseTypes === undefined ||
    supportsCommercialLeaseType(dealType, category)
  );
}
function allowsCommercialOfficeFilters({
  category,
  attributes,
}: z.infer<typeof searchObject>) {
  if (category === 'commercial')
    return (
      attributes.furniture === undefined ||
      typeof attributes.furniture === 'boolean'
    );
  return !Object.keys(attributes).some((code) =>
    Object.hasOwn(commercialOfficeFilters, code),
  );
}
const categoryGroupIssue = {
  path: ['categoryGroup'],
  message: 'Category group requires a sale search without an exact category',
};
const moveInMaxIssue = {
  path: ['moveInMax'],
  message: 'Move-in budget requires a long-term residential rental search',
};
const noCommissionIssue = {
  path: ['noCommission'],
  message: 'Commission filter requires a long-term residential rental search',
};
const longRentDurationIssue = {
  path: ['longRentDuration'],
  message: 'Rental duration requires a long-term rental search',
};
const annualCommercialRentIssue = {
  path: ['commercialRentPricePerM2Year'],
  message:
    'Annual commercial rent requires the commercial category and long-term rental',
};
const roomFilterIssue = {
  path: ['attributes'],
  message:
    'Room filters require the room category, and rooms for rent require a long-term rental',
};
const newBuildFilterIssue = {
  path: ['newBuildCompletion'],
  message: 'New-build details require a primary-market sale search',
};
const countryHouseFilterIssue = {
  path: ['attributes'],
  message: 'Country-house filters require the house or townhouse category',
};
const countryGasFilterIssue = {
  path: ['attributes', 'country_gas_source'],
  message: 'Gas source requires the house, townhouse or land category',
};
const accessibilityFilterIssue = {
  path: ['attributes'],
  message: 'Accessibility filters require an apartment category',
};
const parkingFilterIssue = {
  path: ['attributes'],
  message: 'Parking filters require the parking category',
};
const commercialLeaseTypeIssue = {
  path: ['commercialLeaseTypes'],
  message: 'Lease types require long-term commercial rental search',
};
function allowsCommercialInfrastructure({
  category,
  commercialInfrastructure,
}: z.infer<typeof searchObject>) {
  return commercialInfrastructure === undefined || category === 'commercial';
}
const commercialInfrastructureIssue = {
  path: ['commercialInfrastructure'],
  message: 'Infrastructure filters require the commercial category',
};
const commercialOfficeFilterIssue = {
  path: ['attributes'],
  message:
    'Office filters require the commercial category and furniture requires a boolean',
};
const houseOfferIssue = {
  path: ['houseOffer'],
  message: 'House offer requires a house sale or long-term rental search',
};
function allowsGeoAreas(input: z.infer<typeof searchObject>) {
  return (
    input.geoAreas === undefined ||
    legacyGeographyKeys.every((key) => input[key] === undefined)
  );
}
const geoAreasIssue = {
  path: ['geoAreas'],
  message: 'Choose either geoAreas or the legacy geography fields',
};
const searchOpenApi = {
  anyOf: [
    { not: { required: ['categoryGroup'] } },
    {
      properties: { dealType: { enum: ['sale'] } },
      required: ['dealType'],
      not: { required: ['category'] },
    },
  ],
  allOf: [
    {
      anyOf: [
        { not: { required: ['commercialInfrastructure'] } },
        {
          required: ['category'],
          properties: { category: { enum: ['commercial'] } },
        },
      ],
    },
    {
      anyOf: [
        { not: { required: ['commercialLeaseTypes'] } },
        {
          required: ['category', 'dealType'],
          properties: {
            category: { enum: ['commercial'] },
            dealType: { enum: ['long_rent'] },
          },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            required: ['attributes'],
            properties: {
              attributes: {
                anyOf: Object.keys(commercialOfficeFilters).map((code) => ({
                  required: [code],
                })),
              },
            },
          },
        },
        {
          required: ['category'],
          properties: { category: { enum: ['commercial'] } },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            required: ['category'],
            properties: { category: { enum: ['commercial'] } },
          },
        },
        {
          properties: {
            attributes: { properties: { furniture: { type: 'boolean' } } },
          },
        },
      ],
    },
    {
      not: {
        required: ['geoAreas'],
        anyOf: legacyGeographyKeys.map((key) => ({ required: [key] })),
      },
    },
    {
      anyOf: [
        { not: { required: ['commercialRentPricePerM2Year'] } },
        {
          required: ['category', 'dealType'],
          properties: {
            category: { enum: ['commercial'] },
            dealType: { enum: ['long_rent'] },
          },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            required: ['attributes'],
            properties: {
              attributes: {
                anyOf: Object.keys(parkingFilters).map((code) => ({
                  required: [code],
                })),
              },
            },
          },
        },
        {
          required: ['category'],
          properties: { category: { enum: ['parking'] } },
        },
      ],
    },
    {
      anyOf: [
        { not: { required: ['houseOffer'] } },
        {
          required: ['dealType', 'category'],
          properties: {
            dealType: { enum: ['sale', 'long_rent'] },
            category: { enum: ['house'] },
          },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            required: ['attributes'],
            properties: {
              attributes: {
                anyOf: Object.keys(countryHouseFilters).map((code) => ({
                  required: [code],
                })),
              },
            },
          },
        },
        {
          properties: { category: { enum: [...countryHouseCategories] } },
          required: ['category'],
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            anyOf: [
              { required: ['countryGasAvailable'] },
              {
                required: ['attributes'],
                properties: {
                  attributes: { required: ['country_gas_source'] },
                },
              },
            ],
          },
        },
        {
          required: ['category'],
          properties: { category: { enum: [...countryGasCategories] } },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            anyOf: [
              { required: ['moveInMax'] },
              {
                required: ['noCommission'],
                properties: { noCommission: { enum: [true] } },
              },
            ],
          },
        },
        {
          required: ['dealType'],
          properties: {
            dealType: { enum: ['long_rent'] },
            category: { enum: [...rentalBudgetCategories] },
          },
        },
      ],
    },
    {
      anyOf: [
        { not: { required: ['longRentDuration'] } },
        {
          required: ['dealType'],
          properties: {
            dealType: { enum: ['long_rent'] },
            category: { enum: [...longRentDurationCategories] },
          },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            required: ['attributes'],
            properties: {
              attributes: {
                anyOf: accessibilitySearchCodes.map((code) => ({
                  required: [code],
                })),
              },
            },
          },
        },
        {
          required: ['category'],
          properties: {
            category: { enum: [...apartmentAccessibilityCategories] },
          },
        },
        {
          required: ['categoryGroup'],
          properties: { categoryGroup: { enum: ['apartments_for_sale'] } },
        },
      ],
    },
    {
      anyOf: [
        {
          not: {
            anyOf: [
              { required: ['newBuildCompletion'] },
              { required: ['newBuildFinishes'] },
              { required: ['newBuildSaleContracts'] },
            ],
          },
        },
        {
          required: ['dealType'],
          properties: { dealType: { enum: ['sale'] } },
          anyOf: [
            {
              required: ['category'],
              properties: { category: { enum: ['new_build'] } },
            },
            {
              required: ['categoryGroup'],
              properties: { categoryGroup: { enum: ['apartments_for_sale'] } },
            },
          ],
        },
      ],
    },
  ],
};
export const searchSchema = searchObject
  .refine(allowsMoveInMax, moveInMaxIssue)
  .refine(allowsNoCommission, noCommissionIssue)
  .refine(allowsCommercialLeaseTypes, commercialLeaseTypeIssue)
  .refine(allowsGeoAreas, geoAreasIssue)
  .refine(allowsCategoryGroup, categoryGroupIssue)
  .refine(allowsLongRentDuration, longRentDurationIssue)
  .refine(allowsAnnualCommercialRent, annualCommercialRentIssue)
  .refine(allowsRoomFilters, roomFilterIssue)
  .refine(allowsNewBuildFilters, newBuildFilterIssue)
  .refine(allowsCountryHouseFilters, countryHouseFilterIssue)
  .refine(allowsCountryGasFilter, countryGasFilterIssue)
  .refine(allowsHouseOffer, houseOfferIssue)
  .refine(allowsParkingFilters, parkingFilterIssue)
  .refine(allowsCommercialOfficeFilters, commercialOfficeFilterIssue)
  .refine(allowsCommercialInfrastructure, commercialInfrastructureIssue)
  .refine(allowsAccessibilityFilters, accessibilityFilterIssue)
  .meta(searchOpenApi);
export const searchWithoutCursorSchema = searchObject
  .omit({ cursor: true })
  .refine(allowsMoveInMax, moveInMaxIssue)
  .refine(allowsNoCommission, noCommissionIssue)
  .refine(allowsCommercialLeaseTypes, commercialLeaseTypeIssue)
  .refine(allowsGeoAreas, geoAreasIssue)
  .refine(allowsCategoryGroup, categoryGroupIssue)
  .refine(allowsLongRentDuration, longRentDurationIssue)
  .refine(allowsAnnualCommercialRent, annualCommercialRentIssue)
  .refine(allowsRoomFilters, roomFilterIssue)
  .refine(allowsNewBuildFilters, newBuildFilterIssue)
  .refine(allowsCountryHouseFilters, countryHouseFilterIssue)
  .refine(allowsCountryGasFilter, countryGasFilterIssue)
  .refine(allowsHouseOffer, houseOfferIssue)
  .refine(allowsParkingFilters, parkingFilterIssue)
  .refine(allowsCommercialOfficeFilters, commercialOfficeFilterIssue)
  .refine(allowsCommercialInfrastructure, commercialInfrastructureIssue)
  .refine(allowsAccessibilityFilters, accessibilityFilterIssue)
  .meta(searchOpenApi);
export type SearchInput = z.infer<typeof searchSchema>;
export const commercialCoworkingType = 'Коворкинг';

const metroSlots = [
  ['metro', 'metro_walk_minutes', 'metro_transit_minutes'],
  [
    'additional_metro',
    'additional_metro_walk_minutes',
    'additional_metro_transit_minutes',
  ],
  ['metro_3', 'metro_3_walk_minutes', 'metro_3_transit_minutes'],
  ['metro_4', 'metro_4_walk_minutes', 'metro_4_transit_minutes'],
] as const;
export const indexedMetroCodes: ReadonlySet<string> = new Set(
  metroSlots.flat(),
);
export const primaryMetroCodes: ReadonlySet<string> = new Set(metroSlots[0]);
type AttributeFilter = NonNullable<
  SearchInput['attributes'][keyof SearchInput['attributes']]
>;

export function metroSlotFilters(input: SearchInput) {
  const { metro_walk_minutes: walk, metro_transit_minutes: transit } =
    input.attributes;
  return metroSlots.map(([station, walkCode, transitCode]) => {
    const times: [string, AttributeFilter][] = [];
    if (walk !== undefined) times.push([walkCode, walk]);
    if (transit !== undefined) times.push([transitCode, transit]);
    return { station, times };
  });
}

function nestedAttributeFilter(key: string, value: AttributeFilter) {
  const typed =
    typeof value === 'string' || isEnumSearchAttribute(key)
      ? 'keyword'
      : typeof value === 'boolean'
        ? 'boolean'
        : 'number';
  const field = 'attributes.' + typed;
  const clause =
    typeof value === 'object'
      ? 'in' in value
        ? { terms: { [field]: value.in } }
        : {
            range: {
              [field]: {
                ...(value.min !== undefined ? { gte: value.min } : {}),
                ...(value.max !== undefined ? { lte: value.max } : {}),
              },
            },
          }
      : { term: { [field]: value } };
  return nestedAttributeCondition(key, clause);
}

function nestedAttributeCondition(
  key: string,
  condition: Record<string, unknown>,
) {
  return {
    nested: {
      path: 'attributes',
      query: {
        bool: { filter: [{ term: { 'attributes.code': key } }, condition] },
      },
    },
  };
}

export function searchPriceRanges(input: SearchInput) {
  const annualRent = input.commercialRentPricePerM2Year;
  const monthlyRent = annualRent && {
    min: annualRent.min === undefined ? undefined : annualRent.min / 12,
    max: annualRent.max === undefined ? undefined : annualRent.max / 12,
  };
  return [
    ['price', input.price],
    ['price_per_m2', input.pricePerM2],
    ['price_per_m2', monthlyRent],
  ] as const;
}
export function selectedDealTerms(input: SearchInput) {
  return {
    saleType: input.dealType === 'sale' ? input.saleType : undefined,
    prepayment: input.dealType === 'long_rent' ? input.prepayment : undefined,
    longRentDuration:
      input.dealType === 'long_rent' ? input.longRentDuration : undefined,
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
  const { saleType, prepayment, longRentDuration } = selectedDealTerms(input);
  // Tombstones have no published_at. Only spatial filters require a location.
  const filter: unknown[] = [{ range: { published_at: { gt: 'now-720h' } } }];
  const localityNames = localityAlternatives(input);
  for (const [key, value] of Object.entries({
    category: input.category,
    deal_type: input.dealType,
    sale_type: saleType,
    house_offer: input.houseOffer,
    prepayment,
    long_rent_duration: longRentDuration,
    no_commission: input.noCommission === true ? true : undefined,
    has_photos: input.hasPhotos === true ? true : undefined,
    region_code: input.regionCode,
    locality: localityNames ? undefined : input.locality,
    district: input.districts ? undefined : input.district,
    seller_type: input.sellerType,
    developer_id: input.developerId,
    complex_id: input.complexId,
    source_type: input.sourceType,
  }))
    if (value !== undefined) filter.push({ term: { [key]: value } });
  if (localityNames) filter.push({ terms: { locality: localityNames } });
  if (input.moveInMax !== undefined)
    filter.push({ range: { move_in_amount: { lte: input.moveInMax } } });
  if (
    !input.category &&
    (input.moveInMax !== undefined || input.noCommission === true)
  )
    filter.push({ terms: { category: rentalBudgetCategories } });
  if (input.categoryGroup === 'apartments_for_sale')
    filter.push({ terms: { category: apartmentsForSaleCategories } });
  if (input.commercialLeaseTypes)
    filter.push({
      terms: { commercial_lease_type: input.commercialLeaseTypes },
    });
  if (input.commercialInfrastructure)
    filter.push({
      nested: {
        path: 'attributes',
        query: {
          bool: {
            filter: [
              { terms: { 'attributes.code': input.commercialInfrastructure } },
              { term: { 'attributes.boolean': true } },
            ],
          },
        },
      },
    });
  if (input.countryGasAvailable) {
    const attribute = (code: string, clause?: unknown) => ({
      nested: {
        path: 'attributes',
        query: {
          bool: {
            filter: [
              { term: { 'attributes.code': code } },
              ...(clause ? [clause] : []),
            ],
          },
        },
      },
    });
    filter.push({
      bool: {
        minimum_should_match: 1,
        should: [
          attribute('country_gas_source', {
            terms: { 'attributes.keyword': availableCountryGasSources },
          }),
          {
            bool: {
              filter: [
                attribute('gas_supply', {
                  term: { 'attributes.boolean': true },
                }),
              ],
              must_not: [attribute('country_gas_source')],
            },
          },
        ],
      },
    });
  }
  if (input.newBuildFinishes)
    filter.push({ terms: { new_build_finish: input.newBuildFinishes } });
  if (input.newBuildSaleContracts)
    filter.push({
      terms: { new_build_sale_contract: input.newBuildSaleContracts },
    });
  if (input.newBuildCompletion) {
    const { completed, years, fromYear } = input.newBuildCompletion;
    const planned: unknown[] = [];
    if (years) planned.push({ terms: { new_build_completion_year: years } });
    if (fromYear !== undefined)
      planned.push({ range: { new_build_completion_year: { gte: fromYear } } });
    const should: unknown[] = [];
    const completedFilter = {
      term: { new_build_completion_status: 'completed' },
    };
    if (completed) should.push(completedFilter);
    if (planned.length)
      should.push({
        bool: {
          should: planned,
          minimum_should_match: 1,
          must_not: [completedFilter],
        },
      });
    filter.push({ bool: { should, minimum_should_match: 1 } });
  }
  const districts = districtSelection(input);
  if (districts) filter.push({ terms: { district: districts } });
  if (input.geoAreas) filter.push(geoAreaIndexFilter(input.geoAreas));
  for (const [key, value] of searchPriceRanges(input))
    if (value)
      filter.push({
        range: {
          [key]: {
            ...(value.min !== undefined ? { gte: value.min } : {}),
            ...(value.max !== undefined ? { lte: value.max } : {}),
          },
        },
      });
  if (input.commercialRentPricePerM2Year)
    filter.push({
      bool: {
        must_not: [
          {
            nested: {
              path: 'attributes',
              query: {
                bool: {
                  filter: [
                    { term: { 'attributes.code': 'commercial_property_type' } },
                    { term: { 'attributes.keyword': commercialCoworkingType } },
                  ],
                },
              },
            },
          },
        ],
      },
    });
  if (input.publishedAfter)
    filter.push({ range: { published_at: { gte: input.publishedAfter } } });
  const stations = input.metroStations;
  if (stations)
    filter.push({
      bool: {
        minimum_should_match: 1,
        should: metroSlotFilters(input).map(({ station, times }) => ({
          bool: {
            filter: [
              nestedAttributeCondition(station, {
                terms: { 'attributes.keyword': stations },
              }),
              ...times.map(([key, value]) => nestedAttributeFilter(key, value)),
            ],
          },
        })),
      },
    });
  for (const [key, value] of Object.entries(input.attributes)) {
    if (stations && primaryMetroCodes.has(key)) continue;
    filter.push(nestedAttributeFilter(key, value));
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
