import { expect, test } from 'vitest';
import {
  isSaleOnlySearchAttribute,
  isSearchAttribute,
  supportsRoomFilter,
} from './search-filter-capabilities';

test('exposes recognized search filters and excludes fields defined only for publication', () => {
  expect(isSearchAttribute('area')).toBe(true);
  expect(isSearchAttribute('room_layout')).toBe(true);
  expect(isSearchAttribute('commercial_building_class')).toBe(true);
  expect(isSearchAttribute('allows_pets')).toBe(true);
  expect(isSearchAttribute('room_details')).toBe(false);
  expect(isSearchAttribute('automatic_gates')).toBe(false);
  expect(isSearchAttribute('constructor')).toBe(false);
});

test('rooms remain available for residential objects and broad searches', () => {
  for (const category of ['', 'apartment', 'room', 'house', 'townhouse'])
    expect(supportsRoomFilter(category)).toBe(true);

  for (const category of ['commercial', 'land', 'parking'])
    expect(supportsRoomFilter(category)).toBe(false);
});

test('identifies mortgage and market filters as sale-only', () => {
  expect(isSaleOnlySearchAttribute('mortgage')).toBe(true);
  expect(isSaleOnlySearchAttribute('market')).toBe(true);
  expect(isSaleOnlySearchAttribute('floor')).toBe(false);
});
