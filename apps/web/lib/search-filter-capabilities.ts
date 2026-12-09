// Keep in sync with attributeFilters in the API search contract.
// Listing publication also supports attributes that are not indexed for search.
const searchAttributes = new Set([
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
  'window_view',
  'land_status',
  'electricity',
  'gas_supply',
  'water_supply',
  'sewerage',
  'heating',
]);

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

export function supportsRoomFilter(category: string): boolean {
  return category === '' || roomCategories.has(category);
}

export function isSaleOnlySearchAttribute(code: string): boolean {
  return code === 'mortgage' || code === 'market';
}
