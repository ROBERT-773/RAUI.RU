import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import type { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';
import { HouseInfo } from './modules/geo/house-info';

test('house facts match an imported building without mixing adjacent houses', async () => {
  const target = new URL(process.env.TEST_DATABASE_URL ?? '');
  assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname));
  assert.match(target.pathname, /^\/raui_test_[a-z0-9_]+$/);
  const pool = new Pool({ connectionString: target.toString() });
  try {
    await migrate(pool);
    const addHouse = (
      address: string,
      floors: number | null,
      year: number | null,
      longitude: number | null,
    ) =>
      pool.query(
        `INSERT INTO house_info(address,fias_guid,floors,year,coordinates)
         VALUES($1,$2,$3,$4,
           ST_SetSRID(ST_MakePoint($5::double precision,55.7652758),4326)::geography)`,
        [address, randomUUID(), floors, year, longitude],
      );
    const longitude = 37.6036975;
    await addHouse('Москва, Тверская улица, 19', 12, 1968, longitude);
    await addHouse('Москва, Тверская улица, 19к2', 17, 2006, 37.6038);
    await addHouse('Москва, Тверская улица, 19с1', 4, null, null);
    const facts = new HouseInfo({
      rows: async (query: string, values: unknown[]) =>
        (await pool.query(query, values)).rows,
    } as Database);
    const place = {
      regionCode: 'moscow',
      latitude: 55.7652758,
      longitude,
    };
    assert.deepEqual(
      await facts.lookup({
        ...place,
        address: 'г. Москва, ул. Тверская, д. 19',
      }),
      { floors: 12, building_year: 1968 },
    );
    assert.deepEqual(
      await facts.lookup({
        ...place,
        address: 'Москва, Тверская улица, 19, корпус 2',
      }),
      { floors: 17, building_year: 2006 },
    );
    assert.deepEqual(
      await facts.lookup({
        ...place,
        address: 'Москва, Тверская улица, 19, строение 1',
      }),
      { floors: 4 },
    );
    assert.deepEqual(
      await facts.lookup({ ...place, address: 'Москва, Тверская улица, 20' }),
      {},
    );
    assert.deepEqual(
      await facts.lookup({
        ...place,
        longitude: longitude + 0.02,
        address: 'Москва, Тверская улица, 19',
      }),
      {},
    );
    await addHouse('Москва, Тверская улица, 19', 15, 1968, longitude);
    assert.deepEqual(
      await facts.lookup({ ...place, address: 'Москва, Тверская улица, 19' }),
      {},
    );
  } finally {
    await pool.end();
  }
});
