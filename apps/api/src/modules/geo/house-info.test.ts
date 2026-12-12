import { BadRequestException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '../database/database';
import { HouseInfo, HouseInfoController } from './house-info';

const request = {
  address: 'Москва, Тверская улица, 19',
  latitude: 55.7652758,
  longitude: 37.6036975,
  regionCode: 'moscow',
};

const house = {
  address: request.address,
  floors: 12,
  year: 1968,
  hasCoordinates: true,
  nearby: true,
};

function controller(
  rows: (Omit<typeof house, 'floors' | 'year'> & {
    floors: number | null;
    year: number | null;
  })[],
  onQuery: (sql: string, values: unknown[]) => void = () => {},
) {
  return new HouseInfoController(
    new HouseInfo({
      rows: async (sql: string, values: unknown[]) => {
        onQuery(sql, values);
        return rows;
      },
    } as unknown as Database),
  );
}

test('house facts use canonical full address and longitude–latitude PostGIS order', async () => {
  const api = controller([house], (sql, values) => {
    assert.match(sql, /FROM house_info/);
    assert.match(sql, /ST_DWithin\(coordinates, origin\.point, \$4\)/);
    assert.deepEqual(values, [
      'москва, тверская улица, 19',
      request.longitude,
      request.latitude,
      30,
      101,
    ]);
  });
  assert.deepEqual(
    await api.lookup({
      ...request,
      address: 'Россия, г. Москва, ул. Тверская, д. 19',
    }),
    { floors: 12, building_year: 1968 },
  );
});

test('an exact confirmed address works without coordinates and omits unknown facts', async () => {
  assert.deepEqual(
    await controller([
      { ...house, floors: null, hasCoordinates: false, nearby: false },
    ]).lookup(request),
    { building_year: 1968 },
  );
  assert.deepEqual(
    await controller([{ ...house, year: null }]).lookup(request),
    { floors: 12 },
  );
  assert.deepEqual(
    await controller([
      { ...house, year: new Date().getUTCFullYear() + 1 },
    ]).lookup(request),
    { floors: 12 },
  );
});

test('nearby selection still requires the same street, locality and complete building suffix', async () => {
  const candidate = {
    ...house,
    address:
      'Санкт-Петербург, муниципальный округ, Пушкин, улица Лесная, 19к1с2лита',
  };
  const scoped = {
    ...request,
    address:
      'Санкт-Петербург, г. Пушкин, ул. Лесная, д. 19, корп. 1, стр. 2, литера А',
    regionCode: 'saint_petersburg',
  };
  const api = controller([
    candidate,
    { ...candidate, address: candidate.address.replace('19к1', '19к3') },
    { ...candidate, address: candidate.address.replace('Пушкин', 'Павловск') },
    { ...candidate, address: candidate.address.replace('Лесная', 'Кленовая') },
  ]);
  assert.deepEqual(await api.lookup(scoped), {
    floors: 12,
    building_year: 1968,
  });
  assert.deepEqual(
    await api.lookup({
      ...scoped,
      address: scoped.address.replace('литера А', 'литера Б'),
    }),
    {},
  );
});

test('wrong coordinates, ambiguous houses, private units and unsupported regions return no facts', async () => {
  const far = controller([{ ...house, nearby: false }]);
  assert.deepEqual(await far.lookup(request), {});
  assert.deepEqual(
    await controller([house, { ...house, floors: 8 }]).lookup(request),
    {},
  );
  const noLookup = controller([], () =>
    assert.fail('An unsupported request reached the building database'),
  );
  assert.deepEqual(
    await noLookup.lookup({ ...request, regionCode: 'ryazan' }),
    {},
  );
  assert.deepEqual(
    await noLookup.lookup({ ...request, address: request.address + ', кв. 8' }),
    {},
  );
  await assert.rejects(
    () => noLookup.lookup({ ...request, latitude: 91 }),
    BadRequestException,
  );
  await assert.rejects(
    () => noLookup.lookup({ ...request, longitude: '37.6' }),
    BadRequestException,
  );
});

test('a streetless village matches a full locality and house only', async () => {
  const village = {
    ...house,
    address: 'Московская область, Новая, 19',
    hasCoordinates: false,
    nearby: false,
  };
  const api = controller([village], (_sql, values) => {
    assert.equal(values[0], 'московская область, новая, 19');
  });
  assert.deepEqual(
    await api.lookup({
      ...request,
      regionCode: 'moscow_oblast',
      address: 'деревня Новая, 19',
    }),
    { floors: 12, building_year: 1968 },
  );
  assert.deepEqual(
    await controller([{ ...village, nearby: true }]).lookup({
      ...request,
      regionCode: 'moscow_oblast',
      address: 'деревня Новая, 20',
    }),
    {},
  );
});

test('lettered corpuses and house ranges match the same explicit FIAS suffix only', async () => {
  const extended = {
    ...house,
    address: 'Санкт-Петербург, Невский проспект, 1-3ка',
    hasCoordinates: false,
    nearby: false,
  };
  const scope = {
    ...request,
    regionCode: 'saint_petersburg',
  };
  const api = controller([extended]);
  assert.deepEqual(
    await api.lookup({
      ...scope,
      address: 'Санкт-Петербург, Невский проспект, 1-3, корпус А',
    }),
    { floors: 12, building_year: 1968 },
  );
  assert.deepEqual(
    await api.lookup({
      ...scope,
      address: 'Санкт-Петербург, Невский проспект, 1-3, литера А',
    }),
    {},
  );
  assert.deepEqual(
    await api.lookup({
      ...scope,
      address: 'Санкт-Петербург, Невский проспект, 1, корпус А',
    }),
    {},
  );
});
