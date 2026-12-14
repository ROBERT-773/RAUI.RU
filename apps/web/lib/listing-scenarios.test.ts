import { test, expect } from 'vitest';
import {
  cleanListingAttributes,
  cleanListingTerms,
  commercialListingTypes,
  isListingScenario,
  listingRequiredFields,
  listingModes,
  listingTermVisible,
  listingFieldRule,
  listingMeasurementIssues,
  listingTermsIssues,
} from '@raui/types/product';
import {
  listingAttributeFields,
  publicListingAttributeEntries,
} from './listing-attribute-fields';
import {
  attributeIssues,
  termsIssues,
  usesApartmentSteps,
} from './listing-form-validation';

const categories = [
  'apartment',
  'room',
  'aparthotel',
  'house',
  'townhouse',
  'land',
  'commercial',
  'parking',
];
for (const category of categories)
  for (const mode of listingModes) {
    test('publication contract ' + category + ' ' + mode, () => {
      const home = !['land', 'commercial', 'parking'].includes(category);
      const sale = mode === 'sale';
      const supported = mode !== 'short_rent' || home;
      expect(isListingScenario(mode, category)).toBe(supported);
      expect(usesApartmentSteps(mode, category)).toBe(supported);
      if (!supported) return;
      const terms = {
        contactName: 'Тест',
        contactMode: 'messages',
        deposit: 0,
        ownerCount: '2',
        saleType: 'direct',
        negotiable: true,
        minimumNights: 2,
        guestCapacity: 3,
        commercialLeaseType: 'direct',
        petsPolicy: 'Да',
        longRentDuration: 'year_or_longer',
        utilitiesIncluded: true,
      };
      const visible = cleanListingTerms(mode, category, terms);
      expect(visible.contactName).toBe('Тест');
      expect('deposit' in visible).toBe(!sale);
      expect('saleType' in visible).toBe(home && sale);
      expect('ownerCount' in visible).toBe(
        sale && (home || category === 'land'),
      );
      expect('negotiable' in visible).toBe(sale);
      expect('minimumNights' in visible).toBe(mode === 'short_rent');
      expect('petsPolicy' in visible).toBe(home && !sale);
      expect('commercialLeaseType' in visible).toBe(
        mode === 'long_rent' && category === 'commercial',
      );
      expect('longRentDuration' in visible).toBe(mode === 'long_rent');
      expect(listingTermsIssues(mode, category, visible, true)).toEqual({});
      expect(termsIssues(mode, visible, {}, true, category)).toEqual({});
      const required = listingRequiredFields(mode, category, {
        commercial_property_type: 'Офис',
      });
      const definitions = required.map((code) => ({
        name: code,
        code,
        kind: 'number',
        required: false,
        options: [],
      }));
      const ui = listingAttributeFields(
        category,
        definitions,
        'Офис',
        {},
        mode,
      );
      expect(ui.filter((f) => f.required).map((f) => f.code)).toEqual(required);
      expect(Object.keys(attributeIssues(ui, {}, false))).toEqual(required);
      expect(listingFieldRule(mode, category, 'mortgage').visible).toBe(sale);
    });
  }
test.each(commercialListingTypes)(
  'commercial subtype %s respects dependencies in editor and card',
  (type) => {
    const values = {
      commercial_property_type: type,
      area: 87,
      commercial_building_use: 'office_building',
      commercial_has_cafe: true,
      commercial_finish: 'С отделкой',
      commercial_hotel_rooms: 9,
      commercial_loading: true,
      automatic_gates: true,
      commercial_workplaces: 4,
      commercial_business_kind: 'Студия',
      land_status: 'ИЖС',
      land_access: 'asphalt',
      electricity: true,
      rooms: 3,
      balcony: true,
      floor: 2,
    };
    const land = type === 'Коммерческая земля';
    const cleaned = cleanListingAttributes('long_rent', 'commercial', values);
    expect(cleaned).toEqual(
      Object.fromEntries(
        publicListingAttributeEntries(values, 'commercial', 'long_rent'),
      ),
    );
    expect('rooms' in cleaned || 'balcony' in cleaned).toBe(false);
    expect('commercial_has_cafe' in cleaned).toBe(!land);
    expect('land_status' in cleaned).toBe(land);
    expect('commercial_loading' in cleaned).toBe(
      ['Склад', 'Производство'].includes(type),
    );
    expect('commercial_hotel_rooms' in cleaned).toBe(type === 'Гостиница');
    expect('commercial_business_kind' in cleaned).toBe(
      type === 'Готовый бизнес',
    );
    if (land)
      expect(Object.keys(cleaned).sort()).toEqual([
        'area',
        'commercial_property_type',
        'electricity',
        'land_access',
        'land_status',
      ]);
  },
);
test('a change clears hidden values but keeps explicit zero and ground floor', () => {
  expect(
    cleanListingAttributes('sale', 'parking', {
      parking_unit_type: 'parking_space',
      parking_facility_type: 'ground',
      parking_inspection_pit: true,
      ceiling_height: 3,
      floor: -2,
    }),
  ).toEqual({
    parking_unit_type: 'parking_space',
    parking_facility_type: 'ground',
  });
  expect(
    cleanListingTerms('long_rent', 'commercial', {
      commercialExpenses: 'included',
      commercialExpenseAmount: 5000,
      deposit: 0,
    }),
  ).toEqual({ commercialExpenses: 'included', deposit: 0 });
  expect(
    listingMeasurementIssues({
      rooms: 0,
      kitchen_area: 0,
      floor: 0,
      floors: 17,
    }),
  ).toEqual({});
  expect(
    listingMeasurementIssues({ room_area: 41, living_area: 42, area: 40 }),
  ).toHaveProperty('room_area');
  expect(listingMeasurementIssues({ floor: -2, floors: 12 })).toEqual({});
  expect(listingTermVisible('unknown', 'room', 'saleType')).toBe(false);
  expect(isListingScenario('long_rent', 'new_build')).toBe(false);
  expect(isListingScenario('short_rent', 'secondary')).toBe(false);
  expect(isListingScenario('sale', 'new_build')).toBe(true);
  expect(
    listingTermsIssues(
      'short_rent',
      'house',
      {
        minimumNights: 5,
        guestCapacity: 2,
        availableFrom: '2030-01-01',
        availableUntil: '2030-01-05',
      },
      true,
    ),
  ).toHaveProperty('availableUntil');
});
