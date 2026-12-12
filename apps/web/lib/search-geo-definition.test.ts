import { expect, test } from 'vitest';
import { readSearchGeoAreas } from './search-geo-definition';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from './search-url-definition';
import { describeSearchFilters } from './saved-search-summary';

test('makes a shareable search from exact paired districts in both regions', () => {
  const district = { locality: 'Москва', district: 'Центральный' };
  const otherDistrict = { locality: 'Троицк', district: 'Центральный' };
  const geoAreas = [
    { regionCode: 'moscow_oblast' },
    { regionCode: 'moscow', districts: [otherDistrict, district, district] },
  ];
  const definition = decodeSearchDefinition(
    encodeSearchDefinition({ geoAreas }),
  );
  expect(definition?.geoAreas).toEqual([
    { regionCode: 'moscow', districts: [district, otherDistrict] },
    { regionCode: 'moscow_oblast' },
  ]);
  expect(describeSearchFilters(definition!).filter(({ geo }) => geo)).toEqual([
    {
      field: 'geoAreas',
      label: 'Район',
      value: 'Центральный, Москва',
      geo: { regionCode: 'moscow', district },
    },
    {
      field: 'geoAreas',
      label: 'Район',
      value: 'Центральный, Троицк',
      geo: { regionCode: 'moscow', district: otherDistrict },
    },
    {
      field: 'geoAreas',
      label: 'Регион',
      value: 'moscow_oblast',
      geo: { regionCode: 'moscow_oblast' },
    },
  ]);
});

test('does not silently widen an invalid selection from a direct link', () => {
  const geoAreas = [{ regionCode: 'moscow', districts: [] }];
  const url = JSON.stringify({
    category: 'house',
    regionCode: 'moscow',
    geoAreas,
  });
  expect(readSearchGeoAreas(geoAreas)).toBeUndefined();
  expect(decodeSearchDefinition(url)?.geoAreas).toEqual(geoAreas);
  expect(decodeSearchDefinition(url)?.regionCode).toBe('moscow');
  expect(
    readSearchGeoAreas([
      {
        regionCode: 'moscow',
        districts: [{ locality: 'Москва', district: 'Южный\nокруг' }],
      },
    ]),
  ).toBeUndefined();
});
