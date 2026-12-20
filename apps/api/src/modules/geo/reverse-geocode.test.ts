import { BadRequestException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Database } from '../database/database';
import { AddressSuggestions, GeoController } from './geo';
import {
  hasPrivateUnit,
  sameNumberedHouse,
  lookupOfflineAddresses,
  reverseOfflineAddresses,
} from './offline-addresses';

test('match full house aliases without merging different streets or buildings', () => {
  const match = (q: string) =>
    sameNumberedHouse(q, 'Москва, Тверская улица, 19', 'Москва');
  assert.equal(match('Москва, ул. Тверская, д. 19'), true);
  assert.equal(match('ул Тверская 19'), true);
  for (const q of [
    'Москва, 1-я Тверская-Ямская улица, 19',
    'Москва, Тверская улица, 19с2',
    'Москва, Тверская улица, 19/2',
    'Москва, ул. Тверская, д. 1 9',
    'Москва, ул. Тверская, д. 1.9',
    'Москва, Тверская улица, 19, кв. 8',
    'Москва, Тверская улица',
    'Казань, Тверская улица, 19',
  ]) {
    assert.equal(match(q), false, q);
  }
});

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

test('explicit flat or room numbers never reach address providers or the offline index', async () => {
  let calls = 0;
  const lookup = async () => {
    calls++;
    return [];
  };
  const suggestions = new AddressSuggestions({ lookup }, {
    rows: lookup,
  } as unknown as Database);
  for (const part of [
    'кв. №8',
    'КВАРТИРА 8',
    '8кв.17',
    'комн. №7',
    'комната: 42',
    'кв-17',
    'квартира — 17',
    'комн. - 8',
    'комната – 9',
    'кв-ра #3',
    'кв. ４',
  ]) {
    assert.ok(hasPrivateUnit(part), part);
    assert.deepEqual(lookupOfflineAddresses('unused', part), []);
    assert.deepEqual(await suggestions.lookup({ q: part }), []);
    assert.deepEqual(
      await suggestions.lookup({ q: 'Лесная', address: part }),
      [],
    );
    assert.deepEqual(
      await suggestions.lookup({ q: 'Лесная', locality: part }),
      [],
    );
  }
  assert.equal(calls, 0);
  for (const part of [
    'квартал 7',
    'кв-л 81',
    'кв. м',
    'д. 8/2, корп. 3, стр. 1',
    'Комсомольская 7',
    'офис 3',
  ]) {
    assert.equal(hasPrivateUnit(part), false, part);
  }
});

test('address suggestions discard private units from providers and catalogue fallback', async () => {
  const privateRows = [
    { ...house, district: 'комн. 8' },
    { ...house, formatted: 'Лесная, 9 кв №3' },
    { ...house, locality: 'Москва, комната 7' },
  ];
  for (const includeHouse of [true, false]) {
    const suggestions = new AddressSuggestions(
      {
        lookup: async () =>
          includeHouse ? [...privateRows, house] : privateRows,
      },
      { rows: async () => [...privateRows, house] } as unknown as Database,
    );
    assert.deepEqual(await suggestions.lookup({ q: 'Лесная' }), [house]);
  }
  assert.deepEqual(await controller(privateRows).reverseLookup(origin), []);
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

test('a catalogue address can include a district and known building details', async () => {
  const facts = { ...house, district: 'Тверской', houseHints: { floors: 17 } };
  assert.deepEqual(await controller([facts]).reverseLookup(origin), [
    { ...facts, source: 'catalogue' },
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
          (4, 'Лесная улица', 'лесная улица', '', '', 'Москва', 'moscow', 37.6176, 55.7558, NULL, NULL, NULL),
          (5, 'Лесная улица', 'лесная улица', '11, комн. №8', '11', 'Москва', 'moscow', 37.6176, 55.7558, NULL, NULL, NULL);
        CREATE VIRTUAL TABLE address_fts USING fts5(street,house,locality);
        INSERT INTO address_fts(rowid,street,house,locality)
          SELECT id,street_key,house_key,locality FROM addresses WHERE id IN (1,2,5);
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
    assert.deepEqual(
      lookupOfflineAddresses(indexed, 'Лесная').map((match) => match.formatted),
      [house.formatted],
    );
    assert.deepEqual(
      lookupOfflineAddresses(indexed, 'г. Москва, ул. Лесная, д. 9').map(
        (match) => match.formatted,
      ),
      [house.formatted],
    );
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
