import { isCommercialInfrastructureCode } from '@raui/types/product';

const landFields = new Set([
  'area',
  'land_status',
  'electricity',
  'gas_supply',
  'water_supply',
  'sewerage',
  'mortgage',
  'metro',
  'okrug',
  'highway',
  'highway_distance',
]);
const residentialFields = new Set([
  'rooms',
  'bathroom',
  'balcony',
  'loggia',
  'kitchen_furniture',
  'room_furniture',
  'dishwasher',
  'market',
  'living_area',
  'kitchen_area',
]);

const parkingFields = new Set([
  'area',
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'electricity',
  'water_supply',
  'heating',
  'fire_suppression',
  'building_type',
  'building_year',
  'ceiling_height',
  'floor',
  'floors',
  'elevator',
  'equipment',
  'highway',
  'highway_distance',
  'metro',
  'mortgage',
  'okrug',
  'parking',
  'renovation',
]);

const commercialLandFields = new Set([
  ...landFields,
  'commercial_property_type',
]);
export const commercialLand = 'Коммерческая земля';

function isEntranceCount(code: string, name?: string) {
  return (
    /^(?:entrances|(?:building_)?entrances?_count|количество подъездов)$/iu.test(
      code,
    ) || name?.trim().toLocaleLowerCase('ru-RU') === 'количество подъездов'
  );
}

export function isPositiveCountField(code: string): boolean {
  return (
    code === 'rooms_in_apartment' ||
    code === 'rooms_for_rent' ||
    code === 'country_bedroom_count'
  );
}

export function listingAttributeName(
  field: { code: string; name: string },
  isCommercialLand: boolean,
  category?: string,
) {
  if (field.code === 'area') {
    if (isCommercialLand) return 'Площадь участка, м²';
    if (category === 'room') return 'Общая площадь, м²';
  }
  return field.name;
}

export function listingAreaError(
  fields: readonly { code: string; name: string }[],
  attributes: Record<string, unknown>,
  isCommercialLand: boolean,
) {
  const field = fields.find(({ code }) => {
    if (code !== 'area' && code !== 'land_area' && code !== 'room_area')
      return false;
    const value = attributes[code];
    return (
      (typeof value === 'number' ||
        (typeof value === 'string' && value !== '')) &&
      Number(value) <= 0
    );
  });
  if (!field) return;
  return `Укажите значение больше нуля в поле «${listingAttributeName(field, isCommercialLand)}».`;
}

export function dealAttributeFields<T extends { code: string }>(
  fields: T[],
  deal: string,
): T[] {
  return fields.filter(({ code }) => attributeAppliesToDeal(code, deal));
}

function attributeAppliesToDeal(code: string, deal: string) {
  if (code === 'rooms_for_rent') return deal === 'long_rent';
  return (
    deal === 'sale' ||
    (code !== 'mortgage' &&
      code !== 'market' &&
      code !== 'new_build_sale_contract')
  );
}

function attributeAppliesToCategory(
  code: string,
  category: string,
  commercialType?: unknown,
) {
  if (isCommercialInfrastructureCode(code)) return category === 'commercial';
  if (category === 'parking') return parkingFields.has(code);
  if (category === 'land')
    return landFields.has(code) || code === 'country_gas_source';
  if (category === 'commercial' && commercialType === commercialLand)
    return commercialLandFields.has(code);
  if (category === 'commercial')
    return (
      !residentialFields.has(code) &&
      (code !== 'automatic_gates' ||
        commercialType === 'Склад' ||
        commercialType === 'Производство')
    );
  return true;
}

export function listingAttributeFields<
  T extends { code: string; required: boolean; name?: string },
>(category: string, fields: T[], commercialType?: unknown): T[] {
  fields = fields.filter(({ code, name }) => !isEntranceCount(code, name));
  if (
    category === 'room' &&
    fields.some(({ code }) => code === 'rooms_in_apartment')
  )
    return fields.filter(({ code }) => code !== 'rooms');
  if (
    category !== 'parking' &&
    category !== 'land' &&
    category !== 'commercial'
  )
    return fields;
  return fields.filter(
    ({ code, required }) =>
      required || attributeAppliesToCategory(code, category, commercialType),
  );
}

const publicCatalogFields = new Set([
  ...residentialFields,
  'floor',
  'floors',
  'building_year',
  'building_type',
  'ceiling_height',
  'renovation',
  'elevator',
  'passenger_elevators',
  'freight_elevators',
  'automatic_gates',
  'heating',
  'parking',
]);
const publicResidentialFields = new Set([
  'room_details',
  'separate_bathrooms',
  'combined_bathrooms',
  'balcony_count',
  'loggia_count',
  'intercom',
  'concierge',
]);
const publicRoomFields = new Set([
  'rooms_in_apartment',
  'rooms_for_rent',
  'room_area',
]);
const publicHouseFields = new Set([
  'country_house_use',
  'country_house_material',
  'country_heating_type',
  'country_bedroom_count',
  'country_indoor_bathroom',
  'bathhouse',
  'swimming_pool',
  'terrace',
]);
const publicParkingFields = new Set([
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'fire_suppression',
]);

export function publicListingAttributeEntries(
  attributes: Readonly<Record<string, unknown>>,
  category: string,
  deal: string,
) {
  const commercialType = attributes.commercial_property_type;
  return Object.entries(attributes).filter(([code, value]) => {
    if (
      isEntranceCount(code) ||
      value == null ||
      value === '' ||
      !attributeAppliesToDeal(code, deal)
    )
      return false;
    if (isCommercialInfrastructureCode(code))
      return category === 'commercial' && value === true;
    if (publicRoomFields.has(code)) return category === 'room';
    if (publicHouseFields.has(code))
      return category === 'house' || category === 'townhouse';
    if (publicParkingFields.has(code)) return category === 'parking';
    if (publicResidentialFields.has(code))
      return (
        category !== 'land' &&
        category !== 'parking' &&
        category !== 'commercial'
      );
    // The form's complete field list is narrower than the historical public data.
    return (
      !publicCatalogFields.has(code) ||
      attributeAppliesToCategory(code, category, commercialType)
    );
  });
}
