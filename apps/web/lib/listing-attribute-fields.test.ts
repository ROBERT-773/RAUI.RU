import { expect, test } from 'vitest';
import {
  apartmentRentalAmenities,
  cleanListingAttributes,
  listingCategories,
  listingModes,
} from '@raui/types/product';
import { attributeLabels } from './labels';
import {
  commercialLand,
  listingAttributeFields,
  publicListingAttributeEntries,
} from './listing-attribute-fields';

test('the seven rental amenities are independent of entrance accessibility and parking and scoped to long apartment rent', () => {
  const fields = Object.keys(apartmentRentalAmenities).map((code) => ({
    code,
    required: false,
  }));
  expect(fields).toHaveLength(7);
  expect(attributeLabels).toMatchObject(apartmentRentalAmenities);
  const attributes = Object.fromEntries(
    fields.map(({ code }, i) => [code, i % 2 === 0]),
  );
  for (const category of listingCategories) {
    for (const deal of listingModes) {
      const applies = category === 'apartment' && deal === 'long_rent';
      expect(
        listingAttributeFields(category, fields, undefined, attributes, deal),
      ).toEqual(applies ? fields : []);
      expect(cleanListingAttributes(deal, category, attributes)).toEqual(
        applies ? attributes : {},
      );
      expect(publicListingAttributeEntries(attributes, category, deal)).toEqual(
        applies ? Object.entries(attributes) : [],
      );
    }
  }
});

test('property creation before the deal link retains all eight optional apartment answers', () => {
  const attributes = {
    ...Object.fromEntries(
      Object.keys(apartmentRentalAmenities).map((code) => [code, true]),
    ),
    apartment_layout: 'Смешанная',
  };
  expect(cleanListingAttributes('', 'apartment', attributes)).toEqual(
    attributes,
  );
  expect(cleanListingAttributes('long_rent', 'apartment', attributes)).toEqual(
    attributes,
  );
  for (const deal of ['sale', 'short_rent'])
    expect(cleanListingAttributes(deal, 'apartment', attributes)).toEqual({});
  expect(cleanListingAttributes('', 'room', attributes)).toEqual({});
  for (const incompatible of [
    { rooms: 0 },
    { rooms: '0' },
    { room_details: '[{"area":16,"layout":"isolated"}]' },
  ])
    expect(
      cleanListingAttributes('long_rent', 'apartment', {
        ...attributes,
        ...incompatible,
      }),
    ).not.toHaveProperty('apartment_layout');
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
  expect(listingAttributeFields('apartment', fields)).toEqual([
    fields[0],
    ...fields.slice(3),
  ]);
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
