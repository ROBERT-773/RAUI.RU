import { expect, test } from 'vitest';
import {
  commercialLand,
  listingAttributeFields,
  publicListingAttributeEntries,
} from './listing-attribute-fields';

test('listing forms and public facts omit entrance counts and keep entrance accessibility', () => {
  const accessibility = {
    code: 'accessible_building_entrance',
    name: 'Доступный подъезд',
    required: false,
  };
  expect(
    listingAttributeFields('apartment', [
      { code: 'entrance_count', required: true },
      { code: 'old_entrances', name: 'Количество подъездов', required: false },
      accessibility,
    ]),
  ).toEqual([accessibility]);
  expect(
    publicListingAttributeEntries(
      {
        entrances: 5,
        entrances_count: 5,
        'Количество подъездов': 5,
        [accessibility.code]: true,
      },
      'apartment',
      'sale',
    ),
  ).toEqual([[accessibility.code, true]]);
});

test('automatic gates are relevant to warehouses and production', () => {
  const fields = [{ code: 'automatic_gates', required: false }];
  expect(listingAttributeFields('commercial', fields, 'Склад')).toEqual(fields);
  expect(listingAttributeFields('commercial', fields, 'Производство')).toEqual(
    fields,
  );
  expect(listingAttributeFields('commercial', fields, 'Офис')).toEqual([]);
});

test('commercial listings retain commercial characteristics and omit optional housing fields', () => {
  const fields = [
    { code: 'area', required: true },
    { code: 'commercial_property_type', required: true },
    { code: 'commercial_building_class', required: false },
    { code: 'rooms', required: false },
    { code: 'balcony', required: false },
  ];
  expect(listingAttributeFields('commercial', fields)).toEqual(
    fields.slice(0, 3),
  );
  expect(listingAttributeFields('apartment', fields)).toEqual(fields);
});

test('commercial land keeps the subtype and area without building fields', () => {
  const fields = [
    { code: 'area', required: true },
    { code: 'commercial_property_type', required: true },
    { code: 'floor', required: false },
    { code: 'commercial_finish', required: false },
  ];
  expect(listingAttributeFields('commercial', fields, commercialLand)).toEqual(
    fields.slice(0, 2),
  );
  expect(listingAttributeFields('commercial', fields, 'Офис')).toEqual(fields);
});
