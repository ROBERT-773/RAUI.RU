import { expect, test } from 'vitest';
import type { SearchDefinition } from '@raui/types/product';
import { regionHref, replaceRegion } from './region-route';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from './search-url-definition';

const khimki = { code: 'moscow_oblast', locality: 'Химки' };
const developerId = 'c0f66fb1-5bc5-4465-967e-e39bb6fec757';
const complexId = 'ac8e9ae9-72e9-499b-9146-4d4a9d82da94';
const apartment: SearchDefinition = {
  q: 'рядом с парком',
  category: 'apartment',
  dealType: 'long_rent',
  longRentDuration: 'year_or_longer',
  price: { min: 35000, max: 78000 },
  hasPhotos: true,
  attributes: {
    rooms: { in: [1, 2] },
    area: { min: 40 },
    utilities_included: false,
  },
  sort: 'price_asc',
  sellerType: 'owner',
  limit: 30,
};

test('changing region clears the old geography and cursor without mutating unrelated filters', () => {
  const source: SearchDefinition = {
    ...apartment,
    regionCode: 'moscow',
    locality: 'Москва',
    district: 'Тверской',
    districts: ['Тверской', 'Арбат'],
    metroStations: ['Пушкинская'],
    ruralPath: '/moskva/istra',
    nearby: { latitude: 55.75, longitude: 37.6, radiusMeters: 500 },
    travelTime: {
      latitude: 55.75,
      longitude: 37.6,
      mode: 'pedestrian',
      minutes: 15,
    },
    bounds: [37, 55, 38, 56],
    polygon: [
      [37, 55],
      [37, 56],
      [38, 56],
      [37, 55],
    ],
    cursor: 'old-page',
    attributes: {
      ...apartment.attributes,
      metro: 'Пушкинская',
      metro_walk_minutes: { max: 5 },
      metro_transit_minutes: { max: 15 },
      okrug: 'ЦАО',
      highway: 'Ленинградское',
      highway_distance: { max: 20 },
    },
  };
  const before = structuredClone(source);
  expect(replaceRegion(source, khimki)).toEqual({
    ...apartment,
    regionCode: khimki.code,
    locality: khimki.locality,
  });
  expect(source).toEqual(before);
});

test('changing city clears the selected complex but retains the developer only within that region', () => {
  const base: SearchDefinition = {
    dealType: 'sale',
    categoryGroup: 'apartments_for_sale',
    pricePerM2: { max: 170000 },
  };
  const project = {
    ...base,
    regionCode: 'moscow_oblast',
    locality: 'Долгопрудный',
    developerId,
    complexId,
  };
  expect(replaceRegion(project, khimki)).toEqual({
    ...base,
    regionCode: khimki.code,
    locality: khimki.locality,
    developerId,
  });
  expect(replaceRegion(project, { code: 'tatarstan' })).toEqual({
    ...base,
    regionCode: 'tatarstan',
  });
});

test('a single city and the national search both replace grouped regions', () => {
  const grouped: SearchDefinition = {
    ...apartment,
    geoAreas: [
      {
        regionCode: 'moscow',
        districts: [{ locality: 'Москва', district: 'Арбат' }],
      },
      { regionCode: 'tatarstan' },
    ],
  };
  expect(replaceRegion(grouped, khimki)).toEqual({
    ...apartment,
    regionCode: khimki.code,
    locality: khimki.locality,
  });
  expect(replaceRegion(grouped, { code: '' })).toEqual(apartment);
});

test('home links encode the actual city and use an explicit national marker', () => {
  const city = new URL(regionHref(khimki), 'https://example.test');
  expect(city.pathname).toBe('/search');
  expect(Object.fromEntries(city.searchParams)).toEqual({
    region: khimki.code,
    locality: 'Химки',
  });
  expect(regionHref({ code: '' })).toBe('/search?region=all');
});

test.each([
  '/moskva/kupit-kvartiru',
  '/kupit-kvartiru/dolgoprudny',
  '/kupit-kvartiru/tatarstan',
])('keeps new builds and resale apartments when leaving %s', (path) => {
  const url = new URL(regionHref(khimki, path), 'https://example.test');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    region: khimki.code,
    locality: khimki.locality,
    deal: 'sale',
    categoryGroup: 'apartments_for_sale',
  });
});

test.each([
  '/moskva/snyat-kvartiru',
  '/snyat-kvartiru/tatarstan',
  '/snyat-kvartiru/dolgoprudny',
])('keeps the long-term apartment filter when leaving %s', (path) => {
  const url = new URL(regionHref(khimki, path), 'https://example.test');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    region: khimki.code,
    locality: khimki.locality,
    deal: 'long_rent',
    category: 'apartment',
  });
});

test('choosing the same city keeps the district, metro and map scope across URL reloads', () => {
  const current: SearchDefinition = {
    ...apartment,
    regionCode: 'tatarstan',
    locality: 'Казань',
    district: 'Вахитовский',
    metroStations: ['Площадь Тукая'],
    attributes: { ...apartment.attributes, metro_walk_minutes: { max: 10 } },
    bounds: [49, 55, 50, 56],
  };
  const choice = { code: 'tatarstan', locality: 'Казань' };
  const query = new URLSearchParams({
    definition: encodeSearchDefinition({ ...current, cursor: 'old-page' }),
    mode: 'map',
  });
  const url = new URL(
    regionHref(choice, '/search', query.toString()),
    'https://example.test',
  );
  const decoded = decodeSearchDefinition(url.searchParams.get('definition')!);
  expect(decoded).toEqual(current);
  expect(replaceRegion(decoded!, choice)).toEqual(current);
  expect(url.searchParams.get('mode')).toBe('map');
});

test('selecting the same region preserves districts and the legacy metro attribute', () => {
  const current = {
    regionCode: 'moscow',
    districts: ['Арбат', 'Тверской'],
    attributes: { metro: 'Арбатская' },
  };
  expect(replaceRegion(current, { code: 'moscow' })).toEqual(current);
});

test('preserves repeated metro parameters only for the same place', () => {
  const previous = '?region=moscow&metro=Киевская&metro=Арбатская';
  const href = regionHref({ code: 'moscow' }, '/search', previous);
  expect(
    new URL(href, 'https://example.test').searchParams.getAll('metro'),
  ).toEqual(['Киевская', 'Арбатская']);
  expect(regionHref({ code: '' }, '/search', previous)).toBe(
    '/search?region=all',
  );
});

test.each(['', 'all'])(
  'an explicit national choice (%s) clears even unscoped location filters',
  (code) => {
    const current = {
      ...apartment,
      district: 'Арбат',
      metroStations: ['Арбатская'],
      nearby: { latitude: 55.75, longitude: 37.6, radiusMeters: 500 },
    };
    const query = new URLSearchParams({
      region: 'all',
      definition: encodeSearchDefinition(current),
    });
    const href = regionHref(
      { code, locality: 'Москва' },
      '/search',
      query.toString(),
    );
    const params = new URL(href, 'https://example.test').searchParams;
    expect(params.get('region')).toBe('all');
    expect(params.has('locality')).toBe(false);
    expect(decodeSearchDefinition(params.get('definition')!)).toEqual(
      apartment,
    );
  },
);

test('a region-only URL removes both the old locality and an emptied metro filter', () => {
  const definition = JSON.stringify({
    regionCode: 'moscow_oblast',
    locality: 'Химки',
    attributes: { metro: 'Ховрино' },
    category: 'apartment',
  });
  const query = new URLSearchParams({ definition, locality: 'Химки' });
  const url = new URL(
    regionHref({ code: 'tatarstan' }, '/search', query.toString()),
    'https://example.test',
  );
  expect(url.searchParams.get('region')).toBe('tatarstan');
  expect(url.searchParams.has('locality')).toBe(false);
  expect(decodeSearchDefinition(url.searchParams.get('definition')!)).toEqual({
    category: 'apartment',
    regionCode: 'tatarstan',
  });
});

test('a simple search keeps its deal, price and user query while removing previous city and metro parameters', () => {
  const filters = {
    deal: 'long_rent',
    category: 'apartment',
    budget: '90000',
    moveInMax: '150000',
    noCommission: '1',
    sellerType: 'owner',
    longRentDuration: 'year_or_longer',
    q: 'парк & река',
    filters: '1',
    mode: 'map',
  };
  const old = new URLSearchParams({
    ...filters,
    region: 'moscow',
    city: 'moscow',
    locality: 'Москва',
    metro: 'Арбатская',
  });
  old.append('metro', 'Киевская');
  const href = regionHref(khimki, '/search', '?' + old);
  expect(
    Object.fromEntries(new URL(href, 'https://example.test').searchParams),
  ).toEqual({
    ...filters,
    region: khimki.code,
    locality: 'Химки',
  });
});

test.each([khimki, { code: '' }])(
  'encoded links preserve filters and discard even compact metro data on choosing $code',
  (choice) => {
    const stations = [
      'Киевская',
      'Арбатская',
      'Сокольники',
      'Смоленская',
      'Сокол',
      'Пушкинская',
      'Тверская',
      'Маяковская',
    ];
    const definition = encodeSearchDefinition({
      ...apartment,
      regionCode: 'moscow',
      metroStations: stations,
    });
    expect(JSON.parse(definition)).toHaveProperty('metroV1');
    const old = new URLSearchParams({
      definition,
      city: 'moscow',
      region: 'moscow',
      metro: 'Сокол',
      deal: 'sale',
      mode: 'map',
      filters: '1',
    });
    const params = new URL(
      regionHref(choice, '/search', old.toString()),
      'https://example.test',
    ).searchParams;
    expect(decodeSearchDefinition(params.get('definition')!)).toEqual({
      ...apartment,
      ...(choice.code && {
        regionCode: khimki.code,
        locality: khimki.locality,
      }),
    });
    params.delete('definition');
    expect(Object.fromEntries(params)).toEqual({
      region: choice.code || 'all',
      ...(choice.code && { locality: khimki.locality }),
      mode: 'map',
      filters: '1',
    });
  },
);
