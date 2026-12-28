import { expect, test } from 'vitest';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from './search-url-definition';
import catalogue from './metro-stations.json';
import type { SearchDefinition } from '@raui/types/product';

test('round trips housing move-in filters independently from price and seller', () => {
  for (const category of [
    undefined,
    'apartment',
    'room',
    'aparthotel',
    'house',
    'townhouse',
  ]) {
    const definition: SearchDefinition = {
      dealType: 'long_rent',
      category,
      price: { max: 59000 },
      moveInMax: 115000,
      noCommission: true,
      sellerType: 'agent',
    };
    expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
      definition,
    );
  }
  const original: SearchDefinition = {
    dealType: 'long_rent',
    noCommission: true,
    attributes: { rent_commission: { min: 10 }, rent_deposit: { max: 15000 } },
  };
  expect(
    decodeSearchDefinition(encodeSearchDefinition(original))?.attributes,
  ).toEqual({ rent_deposit: { max: 15000 } });
  expect(original.attributes?.rent_commission).toEqual({ min: 10 });
});

test('drops only unsupported or malformed move-in filters on incoming links', () => {
  for (const scope of [
    {},
    { dealType: 'sale' },
    { dealType: 'short_rent' },
    ...['commercial', 'land', 'parking'].map((category) => ({
      dealType: 'long_rent',
      category,
    })),
  ]) {
    const base = { ...scope, sellerType: 'owner', price: { max: 50000 } };
    expect(
      decodeSearchDefinition(
        JSON.stringify({ ...base, moveInMax: 100000, noCommission: true }),
      ),
    ).toEqual(base);
  }
  for (const moveInMax of [-1, 0, 0.1, 1e15, '50000', null, true]) {
    expect(
      decodeSearchDefinition(
        JSON.stringify({
          dealType: 'long_rent',
          moveInMax,
          noCommission: 'true',
        }),
      ),
    ).toEqual({ dealType: 'long_rent' });
  }
});

test('commercial URLs preserve annual and monthly ranges and remove only the annual rate outside long rent', () => {
  const definition: SearchDefinition = {
    category: 'commercial',
    dealType: 'long_rent',
    pricePerM2: { min: 1500 },
    commercialRentPricePerM2Year: { min: 18000 },
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(
    decodeSearchDefinition(JSON.stringify({ ...definition, dealType: 'sale' })),
  ).toEqual({
    category: 'commercial',
    dealType: 'sale',
    pricePerM2: { min: 1500 },
  });
  expect(
    decodeSearchDefinition(
      JSON.stringify({
        ...definition,
        commercialRentPricePerM2Year: { min: 24000, max: 18000 },
      }),
    ),
  ).toEqual({
    category: 'commercial',
    dealType: 'long_rent',
    pricePerM2: { min: 1500 },
  });
});

test('new build contract links keep multiple explicit contracts alongside the legacy sale type', () => {
  const definition: SearchDefinition = {
    category: 'new_build',
    dealType: 'sale',
    saleType: 'alternative',
    newBuildSaleContracts: ['housing_cooperative', 'assignment'],
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(
    decodeSearchDefinition(
      JSON.stringify({ ...definition, category: 'secondary' }),
    ),
  ).toEqual({
    category: 'secondary',
    dealType: 'sale',
    saleType: 'alternative',
  });
  expect(
    decodeSearchDefinition(
      JSON.stringify({
        ...definition,
        newBuildSaleContracts: ['unknown', 'assignment', 'assignment'],
      }),
    )?.newBuildSaleContracts,
  ).toEqual(['assignment']);
});

test('old house URLs stay unspecified and explicit whole or part is scoped to house sale and long rental', () => {
  const definition: SearchDefinition = { category: 'house', dealType: 'sale' };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  for (const dealType of ['sale', 'long_rent'] as const) {
    const next = { ...definition, dealType, houseOffer: 'part' as const };
    expect(decodeSearchDefinition(encodeSearchDefinition(next))).toEqual(next);
  }
  for (const params of [
    { dealType: 'short_rent' },
    { category: 'townhouse' },
    { houseOffer: 'invalid' },
  ]) {
    expect(
      decodeSearchDefinition(
        JSON.stringify({ ...definition, houseOffer: 'whole', ...params }),
      ),
    ).not.toHaveProperty('houseOffer');
  }
});

test('countryside details and guest criteria follow object scope without altering dates or measured areas', () => {
  const attributes = {
    area: { max: 629 },
    rental_available_from: { max: 20270102 },
    rental_available_until: { min: 20270105 },
    guest_capacity: { min: 2 },
    allows_children: true,
    terrace: false,
    country_house_use: 'seasonal',
  };
  const definition: SearchDefinition = {
    dealType: 'short_rent',
    category: 'house',
    attributes,
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(
    decodeSearchDefinition(JSON.stringify({ ...definition, category: 'land' }))
      ?.attributes,
  ).toEqual({
    area: { max: 629 },
    rental_available_from: { max: 20270102 },
    rental_available_until: { min: 20270105 },
  });
});

test('shared URLs retain meaningful new build options and remove them when changing scope', () => {
  const definition: SearchDefinition = {
    category: 'new_build',
    dealType: 'sale',
    newBuildCompletion: {
      completed: true,
      years: [2027, 2029],
      fromYear: 2030,
    },
    newBuildFinishes: ['none', 'pre_fine'],
    attributes: { building_year: { min: 1999 }, renovation: 'Косметический' },
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(
    decodeSearchDefinition(
      JSON.stringify({ ...definition, dealType: 'long_rent' }),
    ),
  ).toEqual({
    category: 'new_build',
    dealType: 'long_rent',
    attributes: definition.attributes,
  });
  expect(
    decodeSearchDefinition(
      JSON.stringify({
        ...definition,
        newBuildCompletion: { years: [1888, 2027, 2027, 2201] },
        newBuildFinishes: ['invalid'],
      }),
    ),
  ).toEqual({
    category: 'new_build',
    dealType: 'sale',
    attributes: definition.attributes,
    newBuildCompletion: { years: [2027] },
  });
});

test('preserves explicit room fields in the appropriate search while leaving legacy rooms alone', () => {
  const definition: SearchDefinition = {
    category: 'room',
    dealType: 'long_rent',
    attributes: {
      rooms_in_apartment: { in: [2, 4] },
      rooms_for_rent: { max: 2 },
      room_area: { min: 12.5 },
      rooms: { min: 1 },
    },
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(
    decodeSearchDefinition(JSON.stringify({ ...definition, dealType: 'sale' }))
      ?.attributes,
  ).toEqual({
    rooms_in_apartment: { in: [2, 4] },
    room_area: { min: 12.5 },
    rooms: { min: 1 },
  });
  expect(
    decodeSearchDefinition(
      JSON.stringify({ ...definition, category: 'apartment' }),
    )?.attributes,
  ).toEqual({
    rooms: { min: 1 },
  });
});

test.each([
  {
    dealType: 'long_rent',
    category: 'room',
    longRentDuration: 'year_or_longer',
  },
  { dealType: 'long_rent', longRentDuration: 'several_months' },
  {
    dealType: 'long_rent',
    category: 'parking',
    longRentDuration: 'year_or_longer',
  },
  { dealType: 'long_rent', category: 'house', prepayment: '1 месяц' },
] as const)(
  'round-trips an explicit or absent rental duration in %j',
  (definition) => {
    expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
      definition,
    );
  },
);

test.each([
  {
    dealType: 'sale',
    category: 'apartment',
    longRentDuration: 'year_or_longer',
  },
  {
    dealType: 'short_rent',
    category: 'parking',
    longRentDuration: 'year_or_longer',
  },
  { dealType: 'long_rent', category: 'apartment', longRentDuration: 'a_week' },
  { longRentDuration: 'several_months' },
] as const)(
  'omits an incompatible or unknown rental duration in %j',
  (definition) => {
    expect(
      decodeSearchDefinition(JSON.stringify(definition)),
    ).not.toHaveProperty('longRentDuration');
  },
);

test('commercial infrastructure URLs normalize alternatives without affecting other filters', () => {
  const definition: SearchDefinition = {
    category: 'commercial',
    dealType: 'long_rent',
    commercialInfrastructure: ['commercial_has_cafe', 'commercial_has_park'],
    attributes: { commercial_has_parking: false },
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  const invalid = {
    ...definition,
    commercialInfrastructure: [
      'commercial_has_park',
      'commercial_has_cafe',
      'commercial_has_park',
      'unknown',
      null,
    ],
  };
  expect(decodeSearchDefinition(JSON.stringify(invalid))).toEqual(definition);
  expect(
    decodeSearchDefinition(JSON.stringify({ ...invalid, category: 'parking' })),
  ).not.toHaveProperty('commercialInfrastructure');
});

test.each(['moscow', 'saint_petersburg'] as const)(
  'every station in %s survives a compact share URL with other criteria',
  (regionCode) => {
    const names = [
      ...new Set(catalogue[regionCode].flatMap(({ stations }) => stations)),
    ];
    const definition: SearchDefinition = {
      regionCode,
      metroStations: names,
      category: 'apartment',
      dealType: 'sale',
      price: { max: 12000000 },
      attributes: { metro_walk_minutes: { max: 10 }, rooms: { min: 2 } },
      sort: 'price_asc',
      limit: 20,
    };
    const params = new URLSearchParams({
      definition: encodeSearchDefinition(definition),
      mode: 'map',
      filters: '1',
    });
    const href = '/search?' + params.toString();
    expect(href.length).toBeLessThan(2048);
    expect(
      decodeSearchDefinition(
        new URL(href, 'https://raui.test').searchParams.get('definition')!,
      ),
    ).toEqual(definition);
  },
);

test('preserves legacy URLs, selection order and future or free-text station names', () => {
  const legacy = { attributes: { metro: 'Тверская' }, regionCode: 'moscow' };
  expect(decodeSearchDefinition(JSON.stringify(legacy))).toEqual(legacy);
  const definition = {
    metroStations: [
      'Тверская',
      'Сокол',
      'Автово',
      'Перово',
      'Выхино',
      'Кузьминки',
      'Водный стадион',
      'Тестовая станция без кода',
    ],
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
  expect(decodeSearchDefinition('{"metroV1":[-1]}')).toBeUndefined();
  expect(decodeSearchDefinition('{"metroV1":[null]}')).toBeUndefined();
});

test('preserves the apartment sale group in a shared map URL', () => {
  const definition: SearchDefinition = {
    categoryGroup: 'apartments_for_sale',
    dealType: 'sale',
    metroStations: [
      'Тверская',
      'Сокол',
      'Автово',
      'Перово',
      'Выхино',
      'Кузьминки',
      'Водный стадион',
      'Тестовая станция без кода',
    ],
    bounds: [36, 54, 38, 56],
  };
  expect(decodeSearchDefinition(encodeSearchDefinition(definition))).toEqual(
    definition,
  );
});

test.each([
  { dealType: 'sale', category: 'apartment' },
  { dealType: 'sale', category: 'new_build' },
  { dealType: 'sale', category: 'secondary' },
  { dealType: 'long_rent' },
  { dealType: 'short_rent', category: 'apartment' },
  {},
] as const)(
  'leaves legacy criteria exact and clears a conflicting group %j',
  (criteria) => {
    expect(decodeSearchDefinition(JSON.stringify(criteria))).toEqual(criteria);
    expect(
      decodeSearchDefinition(
        JSON.stringify({ ...criteria, categoryGroup: 'apartments_for_sale' }),
      ),
    ).toEqual(criteria);
  },
);

test('plot searches drop apartment balconies and keep zoning when restored', () => {
  const attributes = { land_status: 'ИЖС', loggia: true, balcony: true };
  for (const category of ['land', 'apartment'] as const) {
    const definition = { category, dealType: 'sale' as const, attributes };
    const restored = decodeSearchDefinition(encodeSearchDefinition(definition));
    if (category === 'land') {
      expect(restored?.attributes).toEqual({ land_status: 'ИЖС' });
    } else {
      expect(restored?.attributes).toMatchObject({
        loggia: true,
        balcony: true,
      });
    }
  }
});
