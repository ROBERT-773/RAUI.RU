import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Database } from '../database/database';
import { DadataAddresses } from './dadata';
import { AddressSuggestions, GeoController } from './geo';
import { loadRegionDocuments, RegionCatalogue } from './regions';
import { reverseOfflineAddresses } from './offline-addresses';

const origin = { latitude: 55.7558, longitude: 37.6176 };
const house = {
  formatted: 'Москва, Лесная улица, 9',
  locality: 'Москва',
  regionCode: 'moscow',
  latitude: 55.7559,
  longitude: 37.6177,
};

function controller(
  rows: unknown[],
  queried: (query: string, values: unknown[]) => void = () => {},
) {
  return new GeoController(
    new AddressSuggestions(
      {
        lookup: async () =>
          assert.fail('Reverse lookup must not call the remote geocoder'),
      },
      {
        rows: async (query: string, values: unknown[]) => {
          queried(query, values);
          return rows;
        },
      } as unknown as Database,
    ),
  );
}

test('DaData suggestions require a house and precise coordinates, and reverse results stay near the pin', async (context) => {
  const previous = process.env.DADATA_API_KEY;
  process.env.DADATA_API_KEY = 'test-dadata-token';
  context.after(() => {
    if (previous === undefined) delete process.env.DADATA_API_KEY;
    else process.env.DADATA_API_KEY = previous;
  });
  const result = {
    value: house.formatted,
    data: {
      region: 'Москва',
      city: 'Москва',
      street_with_type: 'Лесная улица',
      house: '9',
      geo_lat: String(house.latitude),
      geo_lon: String(house.longitude),
      qc_geo: '0',
    },
  };
  const request = context.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      suggestions: [
        { ...result, data: { ...result.data, house: null } },
        { ...result, data: { ...result.data, qc_geo: '2' } },
        result,
      ],
    }),
  );
  const regions = new RegionCatalogue(
    loadRegionDocuments(join(__dirname, '../../config/regions')),
  );
  const provider = new DadataAddresses(regions);
  const expected = {
    ...house,
    street: result.data.street_with_type,
    house: '9',
  };

  assert.deepEqual(
    await provider.lookup({ mode: 'suggest', query: 'Лесная 9' }),
    [expected],
  );
  assert.deepEqual(await provider.lookup({ mode: 'reverse', ...origin }), [
    expected,
  ]);
  assert.deepEqual(
    await provider.lookup({ mode: 'reverse', ...origin, latitude: 56 }),
    [],
  );
  assert.equal(request.mock.callCount(), 3);
});

test('DaData unavailability is a controlled 503 for address lookups', async (context) => {
  const previous = process.env.DADATA_API_KEY;
  context.after(() => {
    if (previous === undefined) delete process.env.DADATA_API_KEY;
    else process.env.DADATA_API_KEY = previous;
  });
  const provider = new DadataAddresses(
    new RegionCatalogue(
      loadRegionDocuments(join(__dirname, '../../config/regions')),
    ),
  );
  const fetchAddress = context.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Network unavailable');
  });
  delete process.env.DADATA_API_KEY;
  await assert.rejects(
    provider.lookup({ mode: 'suggest', query: 'Лесная 9' }),
    ServiceUnavailableException,
  );
  assert.equal(fetchAddress.mock.callCount(), 0);

  process.env.DADATA_API_KEY = 'test-dadata-token';
  await assert.rejects(
    provider.lookup({ mode: 'reverse', ...origin }),
    ServiceUnavailableException,
  );
  assert.equal(fetchAddress.mock.callCount(), 1);
});

test('reverse lookup returns distinct numbered houses published within the catalogue radius', async () => {
  const api = controller(
    [
      { ...house, formatted: 'Москва, Лесная улица' },
      { ...house, formatted: 'Москва, Лесная улица, 9, кв. 8' },
      { ...house, formatted: 'Москва, 9' },
      house,
      house,
    ],
    (query, values) => {
      assert.match(query, /FROM public_search_listings/);
      assert.match(query, /ST_DWithin\(v\.point::geography/i);
      assert.deepEqual(values.slice(-3), [
        origin.longitude,
        origin.latitude,
        30,
      ]);
    },
  );
  assert.deepEqual(await api.reverseLookup(origin), [
    { ...house, source: 'catalogue' },
  ]);
});

test('reverse lookup returns an empty list when no catalogue address is close', async () => {
  assert.deepEqual(await controller([]).reverseLookup(origin), []);
});

test('reverse lookup rejects invalid coordinates before querying the catalogue', async () => {
  const api = controller([], () =>
    assert.fail('Invalid coordinates reached the database'),
  );
  await assert.rejects(
    async () => api.reverseLookup({ ...origin, latitude: 91 }),
    BadRequestException,
  );
  await assert.rejects(
    async () => api.reverseLookup({ ...origin, longitude: '37.6' }),
    BadRequestException,
  );
  await assert.rejects(
    async () => api.reverseLookup({ ...origin, detail: 'extra' }),
    BadRequestException,
  );
});

test('a prepared OSM address artifact locates only numbered houses within 30 metres', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'raui-reverse-'));
  const legacy = join(directory, 'legacy.sqlite');
  const indexed = join(directory, 'indexed.sqlite');
  try {
    const seed = new DatabaseSync(legacy);
    try {
      seed.exec(`
        PRAGMA user_version=1;
        CREATE TABLE addresses (
          id INTEGER PRIMARY KEY, street TEXT, street_key TEXT, house TEXT,
          house_key TEXT, locality TEXT, region_code TEXT, longitude REAL,
          latitude REAL, levels INTEGER, year INTEGER, metro TEXT
        );
        INSERT INTO addresses VALUES
          (1, 'Лесная улица', 'лесная улица', '9', '9', 'Москва', 'moscow', 37.6177, 55.7559, 5, NULL, NULL),
          (2, 'Лесная улица', 'лесная улица', '9', '9', 'Москва', 'moscow', 37.6178, 55.7559, 5, NULL, NULL),
          (3, 'Лесная улица', 'лесная улица', '10', '10', 'Москва', 'moscow', 37.6180, 55.75605, NULL, NULL, NULL),
          (4, 'Лесная улица', 'лесная улица', '', '', 'Москва', 'moscow', 37.6176, 55.7558, NULL, NULL, NULL);
      `);
    } finally {
      seed.close();
    }

    const prepareArguments = [
      resolve('../../infra/geo/add-address-spatial-index.mjs'),
      legacy,
      indexed,
    ];
    execFileSync(process.execPath, prepareArguments);
    const firstArtifact = await readFile(indexed);
    const repeated = spawnSync(process.execPath, prepareArguments, {
      encoding: 'utf8',
    });
    assert.notEqual(repeated.status, 0);
    assert.match(repeated.stderr, /EEXIST/);
    assert.deepEqual(await readFile(indexed), firstArtifact);
    assert.deepEqual(reverseOfflineAddresses(legacy, origin, 30), []);
    assert.deepEqual(reverseOfflineAddresses(indexed, origin, 30), [
      {
        ...house,
        source: 'openstreetmap',
        attribution: '© OpenStreetMap contributors · Geofabrik',
        attributionUrl: 'https://www.openstreetmap.org/copyright',
        houseHints: { floors: 5 },
      },
    ]);
    assert.deepEqual(
      reverseOfflineAddresses(indexed, { latitude: 0, longitude: 0 }, 30),
      [],
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
