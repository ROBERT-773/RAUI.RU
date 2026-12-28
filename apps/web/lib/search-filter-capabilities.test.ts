import { expect, test } from 'vitest';
import {
  isSaleOnlySearchAttribute,
  isSearchAttribute,
  parseMoveInBudget,
  supportsRoomFilter,
} from './search-filter-capabilities';

test('reads positive whole rubles, including formatted and pasted amounts', () => {
  for (const amount of ['150000', ' 150 000 ', '150\u00A0000', '150\u202F000'])
    expect(parseMoveInBudget(amount)).toBe(150000);
  expect(parseMoveInBudget('999 999 999 999 999')).toBe(999999999999999);
  expect(parseMoveInBudget('1')).toBe(1);
  for (const amount of [
    '',
    ' ',
    '0',
    '-1',
    '1.5',
    '12,1',
    '15 00',
    '3e5',
    '1000000000000000',
  ])
    expect(parseMoveInBudget(amount)).toBeUndefined();
});

test('exposes recognized search filters and excludes fields defined only for publication', () => {
  expect(isSearchAttribute('area')).toBe(true);
  expect(isSearchAttribute('room_layout')).toBe(true);
  expect(isSearchAttribute('commercial_building_class')).toBe(true);
  expect(isSearchAttribute('allows_pets')).toBe(true);
  expect(isSearchAttribute('room_details')).toBe(false);
  for (const code of ['automatic_gates', 'land_status', 'land_area'])
    expect(isSearchAttribute(code)).toBe(true);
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
