import { expect, test } from 'vitest';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from './search-url-definition';
import catalogue from './metro-stations.json';
import type { SearchDefinition } from '@raui/types/product';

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
