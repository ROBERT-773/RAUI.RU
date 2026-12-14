import {
  isCommercialInfrastructureCode,
  supportsAccessibilitySearch,
} from '@raui/types/product';
import { isAccessibilityField } from './listing-accessibility';

const landOnlyFields = new Set(['land_category', 'land_access', 'land_shape']);
const landFields = new Set([
  ...landOnlyFields,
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
  'security',
  'ventilation',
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
  if (field.code === 'land_status') return 'Разрешённое использование';
  if (field.code === 'country_house_material') return 'Материал стен';
  if (
    field.code === 'building_type' &&
    (category === 'commercial' || category === 'parking')
  )
    return 'Тип здания';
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
  if (category === 'land') return landFields.has(code) || code === 'security';
  if (landOnlyFields.has(code)) return false;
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
  T extends { code: string; required: boolean },
>(
  category: string,
  fields: T[],
  commercialType?: unknown,
  answers: Readonly<Record<string, unknown>> = {},
): T[] {
  const house = category === 'house' || category === 'townhouse';
  const has = (code: string) => fields.some((field) => field.code === code);
  const omit = new Set<string>();
  // A legacy yes/no cannot be converted into a specific utility type.
  // Keep the answered control for existing drafts, including an explicit "no".
  const preferDetail = (legacy: string, detail: string) => {
    if (!has(legacy) || !has(detail)) return;
    const answered = (key: string) =>
      answers[key] != null && answers[key] !== '';
    const required = (key: string) =>
      fields.some((f) => f.code === key && f.required);
    if (required(legacy) && required(detail)) return;
    const useLegacy =
      required(legacy) ||
      (!required(detail) && answered(legacy) && !answered(detail));
    omit.add(useLegacy ? detail : legacy);
  };
  if (house || category === 'land')
    preferDetail('gas_supply', 'country_gas_source');
  if (house) {
    preferDetail('heating', 'country_heating_type');
    preferDetail('bathroom', 'country_indoor_bathroom');
  }
  return fields.filter(({ code, required }) => {
    if (isAccessibilityField(code))
      return supportsAccessibilitySearch(category);
    if (code === 'bathroom_area')
      return (
        house ||
        category === 'aparthotel' ||
        supportsAccessibilitySearch(category)
      );
    if (required) return true;
    if (omit.has(code)) return false;
    if (roomFields.has(code)) return category === 'room';
    if (houseFields.has(code) || code === 'land_area') return house;
    if (plotFields.has(code)) return house || category === 'land';
    if (code === 'land_status')
      return (
        house ||
        category === 'land' ||
        (category === 'commercial' && commercialType === commercialLand)
      );
    if (code === 'automatic_gates' && category !== 'commercial') return false;
    if (parkingUnitFields.has(code)) return category === 'parking';
    if (code.startsWith('new_build_')) return category === 'new_build';
    // Older catalogs attach these apartment defaults to every object.
    if (house && houseExcludedFields.has(code)) return false;
    if (house && code === 'building_type' && has('country_house_material'))
      return false;
    if (category === 'commercial') {
      if (code === 'parking' && has('commercial_has_parking')) return false;
      if (code === 'renovation' && has('commercial_finish')) return false;
    }
    if (category === 'room') {
      if (code === 'rooms' && has('rooms_in_apartment')) return false;
      if (code === 'living_area' && has('room_area')) return false;
    }
    if (
      category === 'parking' &&
      code === 'parking' &&
      has('parking_facility_type')
    )
      return false;
    return attributeAppliesToCategory(code, category, commercialType);
  });
}

const houseExcludedFields = new Set(['floor', 'elevator', 'market', 'loggia']);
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
const roomFields = new Set([
  'rooms_in_apartment',
  'rooms_for_rent',
  'room_area',
]);
const houseFields = new Set([
  'country_house_use',
  'country_house_material',
  'country_heating_type',
  'country_bedroom_count',
  'country_indoor_bathroom',
  'garage_on_site',
]);
const plotFields = new Set([
  'country_gas_source',
  'bathhouse',
  'swimming_pool',
  'barbecue',
  'terrace',
  'gazebo',
  'fence',
]);
const parkingUnitFields = new Set([
  'parking_unit_type',
  'parking_facility_type',
  'parking_status',
  'fire_suppression',
  'ventilation',
]);

export function publicListingAttributeEntries(
  attributes: Readonly<Record<string, unknown>>,
  category: string,
  deal: string,
) {
  const commercialType = attributes.commercial_property_type;
  return Object.entries(attributes).filter(([code, value]) => {
    if (value == null || value === '' || !attributeAppliesToDeal(code, deal))
      return false;
    if (isCommercialInfrastructureCode(code))
      return category === 'commercial' && value === true;
    if (roomFields.has(code)) return category === 'room';
    if (houseFields.has(code))
      return category === 'house' || category === 'townhouse';
    if (plotFields.has(code))
      return (
        category === 'house' || category === 'townhouse' || category === 'land'
      );
    if (parkingUnitFields.has(code)) return category === 'parking';
    if (landOnlyFields.has(code)) return category === 'land';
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
