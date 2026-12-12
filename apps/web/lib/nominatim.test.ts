import { afterEach, expect, it, vi } from 'vitest';
import { lookupNominatimBuildings, publicBuildingQuery } from './nominatim';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('allows a house number while rejecting sensitive address details', () => {
  expect(publicBuildingQuery('  Кутузовский  проспект, 2/1  ')).toBe(
    'Кутузовский проспект, 2/1',
  );
  for (const query of [
    'Москва, ул. Тверская, 13, кв. 8',
    'Москва, офис № 3',
    'Москва, +7 999 123 45 67',
    'name@example.com',
  ]) {
    expect(publicBuildingQuery(query)).toBeUndefined();
  }
});

it('shares duplicate lookups, caches the result, and limits all callers together', async () => {
  vi.stubEnv('ADDRESS_NOMINATIM_URL', 'https://address-test.example/search');
  const fetcher = vi.fn(async () =>
    Response.json([
      {
        lat: '55.753',
        lon: '37.617',
        address: {
          country_code: 'ru',
          city: 'Москва',
          road: 'Тверская улица',
          house_number: '13',
        },
      },
      {
        lat: '55.753',
        lon: '37.617',
        address: { country_code: 'ru', city: 'Москва', road: 'Тверская улица' },
      },
    ]),
  );
  vi.stubGlobal('fetch', fetcher);
  const regions = [{ code: 'moscow', name: 'Москва' }];
  const query = 'Москва, Тверская улица, 13';
  const [first, repeated, blocked] = await Promise.all([
    lookupNominatimBuildings(query, regions),
    lookupNominatimBuildings(query.toUpperCase(), regions),
    lookupNominatimBuildings('Москва, другой дом, 6', regions),
  ]);
  expect(first).toEqual({
    status: 'ok',
    candidates: [
      {
        formatted: query,
        locality: 'Москва',
        latitude: 55.753,
        longitude: 37.617,
        source: 'nominatim',
        regionCode: 'moscow',
      },
    ],
  });
  expect(repeated).toEqual(first);
  expect(blocked).toEqual({ candidates: [], status: 'busy' });
  expect(await lookupNominatimBuildings(query, regions)).toEqual(first);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledWith(
    expect.objectContaining({ hostname: 'address-test.example' }),
    expect.objectContaining({
      redirect: 'error',
      headers: expect.objectContaining({
        'User-Agent': expect.stringContaining('raui.ru'),
      }),
    }),
  );
});
