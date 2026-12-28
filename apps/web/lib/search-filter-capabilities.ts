import {
  accessibilitySearchCodes,
  maxRentalMoveInBudget,
  parkingFacilityTypes,
  parkingStatuses,
  parkingUnitTypes,
  type SearchDefinition,
} from '@raui/types/product';
import { listingOptionLabels } from './labels';

const parkingSearchOptions = {
  parking_unit_type: parkingUnitTypes,
  parking_facility_type: parkingFacilityTypes,
  parking_status: parkingStatuses,
};

export const searchEnumOptions: Readonly<Record<string, readonly string[]>> = {
  ...parkingSearchOptions,
  commercial_building_use: Object.keys(
    listingOptionLabels.commercial_building_use ?? {},
  ),
  commercial_access: Object.keys(listingOptionLabels.commercial_access ?? {}),
  country_house_material: Object.keys(
    listingOptionLabels.country_house_material ?? {},
  ),
  country_heating_type: Object.keys(
    listingOptionLabels.country_heating_type ?? {},
  ),
};

const commercialOfficeAttributes = new Set([
  'commercial_building_use',
  'commercial_access',
  'commercial_has_parking',
]);

export function supportsCommercialOfficeSearchAttribute(
  code: string,
  category?: string,
): boolean {
  return category === 'commercial' || !commercialOfficeAttributes.has(code);
}

export function isSearchEnumAttribute(code: string): boolean {
  return Object.hasOwn(searchEnumOptions, code);
}

export function supportsParkingSearchAttribute(
  code: string,
  category?: string,
): boolean {
  return (
    category === 'parking' ||
    (!Object.hasOwn(parkingSearchOptions, code) && code !== 'fire_suppression')
  );
}

export function searchEnumSelection(code: string, value: unknown): string[] {
  const options = isSearchEnumAttribute(code)
    ? searchEnumOptions[code]
    : undefined;
  const chosen =
    value && typeof value === 'object' && 'in' in value ? value.in : value;
  const values = Array.isArray(chosen) ? chosen : [chosen];
  return options?.filter((option) => values.includes(option)) ?? [];
}

export function searchEnumValue(code: string, value: unknown) {
  const selected = searchEnumSelection(code, value);
  return selected.length > 1 ? { in: selected } : selected[0];
}

const countryHouseSearchAttributes = new Set([
  'bathhouse',
  'swimming_pool',
  'terrace',
  'country_house_use',
  'country_house_material',
  'country_heating_type',
  'country_bedroom_count',
  'country_indoor_bathroom',
  'garage_on_site',
]);

export const guestSearchAttributes = [
  'allows_children',
  'allows_pets',
  'allows_smoking',
  'guest_capacity',
] as const;

export function isCountryHouse(category?: string) {
  return category === 'house' || category === 'townhouse';
}

export function supportsCountryGasSearch(category?: string) {
  return category === 'land' || isCountryHouse(category);
}

export function supportsCountrySearchAttribute(
  code: string,
  category?: string,
) {
  if (category === 'land' && (code === 'balcony' || code === 'loggia')) {
    return false;
  }
  if (code === 'country_gas_source') return supportsCountryGasSearch(category);
  return !countryHouseSearchAttributes.has(code) || isCountryHouse(category);
}

export function numericSearchSelection(values?: (number | string)[]): number[] {
  return (
    values?.filter((value): value is number => typeof value === 'number') ?? []
  );
}

// Keep in sync with attributeFilters in the API search contract.
// Listing publication also supports attributes that are not indexed for search.
const searchAttributes = new Set([
  ...accessibilitySearchCodes,
  'rooms',
  'rooms_in_apartment',
  'rooms_for_rent',
  'room_area',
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
  ...commercialOfficeAttributes,
  'commercial_finish',
  'window_view',
  'land_status',
  'automatic_gates',
  'electricity',
  'gas_supply',
  'country_gas_source',
  'water_supply',
  'sewerage',
  'heating',
  'fire_suppression',
  ...Object.keys(parkingSearchOptions),
  ...countryHouseSearchAttributes,
]);

export const roomSearchAttributes = [
  'rooms_in_apartment',
  'rooms_for_rent',
  'room_area',
] as const;

export function supportsRoomSearchAttribute(
  code: string,
  category?: string,
  deal?: string,
): boolean {
  return (
    category === 'room' && (code !== 'rooms_for_rent' || deal === 'long_rent')
  );
}

const roomCategories = new Set([
  'apartment',
  'room',
  'aparthotel',
  'new_build',
  'secondary',
  'house',
  'townhouse',
]);

export function isSearchAttribute(code: string): boolean {
  return searchAttributes.has(code);
}

export function squareMetersToSotkas(value: number): number {
  return Number((value / 100).toPrecision(15));
}

export function sotkasToSquareMeters(value: number): number {
  return Number((value * 100).toPrecision(15));
}

export function searchAreaLabels(category: string) {
  const land = category === 'land';
  return {
    name: land
      ? 'Площадь участка'
      : isCountryHouse(category)
        ? 'Площадь дома'
        : category === 'room'
          ? 'Общая площадь'
          : 'Площадь',
    unit: land ? 'сот.' : 'м²',
  };
}

export type RangeInputs = { min: string; max: string };

export function validMoveInBudget(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= maxRentalMoveInBudget
  );
}

export function parseMoveInBudget(text: string) {
  const amount = text.trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/u.test(amount)) return;
  const value = Number(amount.replaceAll(/\s/g, ''));
  return validMoveInBudget(value) ? value : undefined;
}

export const officeFloorPresets = {
  first: { label: 'Только первый', range: { min: 1, max: 1 } },
  aboveGround: { label: 'Без цоколя и подвала', range: { min: 1 } },
} as const;

type OfficeFloorPreset = keyof typeof officeFloorPresets;

export function officeFloorPreset(
  value: unknown,
): OfficeFloorPreset | undefined {
  if (!value || typeof value !== 'object' || 'in' in value || !('min' in value))
    return;
  if (value.min !== 1) return;
  const max = 'max' in value ? value.max : undefined;
  if (max === 1) return 'first';
  if (max === undefined) return 'aboveGround';
}

export const annualCommercialRentLabel = {
  name: 'Ставка аренды',
  unit: '₽/м²/год',
};

export function supportsAnnualCommercialRent(
  deal?: string,
  category?: string,
): boolean {
  return deal === 'long_rent' && category === 'commercial';
}

export function annualCommercialRentRange(
  value: unknown,
): SearchDefinition['commercialRentPricePerM2Year'] {
  if (!value || typeof value !== 'object') return;
  const { min, max } = value as { min?: unknown; max?: unknown };
  if (min === undefined && max === undefined) return;
  if (
    min !== undefined &&
    (typeof min !== 'number' || !Number.isFinite(min) || min < 0)
  )
    return;
  if (
    max !== undefined &&
    (typeof max !== 'number' || !Number.isFinite(max) || max < 0)
  )
    return;
  if (min !== undefined && max !== undefined && min > max) return;
  return {
    ...(min !== undefined && { min }),
    ...(max !== undefined && { max }),
  };
}

export function rangeInputs(range?: {
  min?: number;
  max?: number;
}): RangeInputs {
  return {
    min: range?.min?.toString() ?? '',
    max: range?.max?.toString() ?? '',
  };
}

export function searchAreaInputs(
  definition: SearchDefinition,
  category: string,
  code: 'area' | 'land_area' = 'area',
): RangeInputs {
  const area = definition.attributes?.[code];
  const land = category === 'land';
  const compatible =
    code === 'land_area'
      ? isCountryHouse(definition.category)
      : land === (definition.category === 'land');
  if (!compatible || !area || typeof area !== 'object')
    return { min: '', max: '' };
  const format = (value: number | undefined) =>
    value === undefined
      ? ''
      : String(land ? squareMetersToSotkas(value) : value);
  return { min: format(area.min), max: format(area.max) };
}

export function supportsRoomFilter(category: string): boolean {
  return category === '' || roomCategories.has(category);
}

export function isSaleOnlySearchAttribute(code: string): boolean {
  return code === 'mortgage' || code === 'market';
}
