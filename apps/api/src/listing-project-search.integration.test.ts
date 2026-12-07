import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { SearchIndex } from './modules/search/index';
import { Search } from './modules/search/search';

test('developer and complex IDs select verified published objects in search and on the map', async () => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  const index = app.get(SearchIndex);
  assert.match(index.alias, /^raui-test-/);
  let indexCreated = false;
  try {
    await migrate(pool);
    configure(app);
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/v1/search';
    const seller = randomUUID();
    const address = randomUUID();
    const source = randomUUID();
    await pool.query(
      `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at)
       VALUES($1,'project-owner@example.test','fixture-only','Test owner','owner',now(),now())`,
      [seller],
    );
    await pool.query(
      `INSERT INTO addresses(id,formatted,locality,region_code,point)
       VALUES($1,'Тестовый дом','Москва','moscow',ST_SetSRID(ST_MakePoint(37.61,55.75),4326))`,
      [address],
    );
    await pool.query(
      "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
      [source],
    );

    async function company(name: string) {
      const { rows } = await pool.query<{ id: string }>(
        "INSERT INTO organizations(name,kind,created_by) VALUES($1,'developer',$2) RETURNING id",
        [name, seller],
      );
      return rows[0]!.id;
    }
    async function complex(developer: string, name: string) {
      const {
        rows: [project],
      } = await pool.query<{ id: string }>(
        'INSERT INTO residential_complexes(organization_id,name,address_id) VALUES($1,$2,$3) RETURNING id',
        [developer, name, address],
      );
      const {
        rows: [building],
      } = await pool.query<{ id: string }>(
        'INSERT INTO buildings(organization_id,complex_id,address_id,name) VALUES($1,$2,$3,$4) RETURNING id',
        [developer, project!.id, address, 'Дом 1'],
      );
      return { id: project!.id, building: building!.id };
    }
    async function listing(building: string | null, status = 'published') {
      const {
        rows: [property],
      } = await pool.query<{ id: string }>(
        `INSERT INTO properties(created_by,category_code,address_id,building_id,attributes)
         VALUES($1,'new_build',$2,$3,'{"area":50,"kitchen_area":10}') RETURNING id`,
        [seller, address, building],
      );
      const {
        rows: [row],
      } = await pool.query<{ id: string }>(
        `INSERT INTO listings(property_id,source_id,seller_id,deal_type,price,title,status,published_at)
         VALUES($1,$2,$3,'sale',10000000,'Квартира в ЖК Сосны',$4,CASE WHEN $4='published' THEN now() END) RETURNING id`,
        [property!.id, source, seller, status],
      );
      return row!.id;
    }
    const developer = await company('Север'),
      otherDeveloper = await company('Северный'),
      hiddenDeveloper = await company('Северная звезда');
    const pines = await complex(developer, 'Сосны'),
      grove = await complex(developer, 'Роща'),
      otherPines = await complex(otherDeveloper, 'Сосны'),
      hidden = await complex(hiddenDeveloper, 'Сосны');
    const visiblePines = await listing(pines.building),
      visibleGrove = await listing(grove.building),
      visibleOther = await listing(otherPines.building),
      unlinked = await listing(null);
    await listing(hidden.building, 'draft');
    await index.initialize();
    indexCreated = true;
    const search = app.get(Search);
    while (await search.sync()) {
      // Wait until the public projection is caught up.
    }

    async function ids(path: string, definition?: Record<string, unknown>) {
      const response = await fetch(
        base + path,
        definition && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(definition),
        },
      );
      const data = (await response.json()) as { items: { id: string }[] };
      assert.equal(
        response.status,
        definition ? 201 : 200,
        JSON.stringify(data),
      );
      return data.items.map(({ id }) => id).sort();
    }
    const region = 'regionCode=moscow';
    const selected = {
      developerId: developer,
      complexId: pines.id,
      dealType: 'sale',
      category: 'new_build',
    };
    assert.deepEqual(
      await ids(`/projects?kind=developer&q=север&${region}`),
      [developer, otherDeveloper].sort(),
    );
    assert.deepEqual(
      await ids(`/projects?kind=complex&q=сос&${region}`),
      [pines.id, otherPines.id].sort(),
    );
    assert.deepEqual(
      await ids(`/projects?kind=complex&developerId=${developer}&${region}`),
      [pines.id, grove.id].sort(),
    );
    assert.deepEqual(
      await ids(`/projects?kind=complex&id=${pines.id}&${region}`),
      [pines.id],
    );
    assert.deepEqual(
      await ids('/projects?kind=complex&regionCode=moscow_oblast'),
      [],
    );
    assert.deepEqual(await ids('', selected), [visiblePines]);
    assert.deepEqual(
      await ids('', { developerId: developer }),
      [visiblePines, visibleGrove].sort(),
    );
    assert.deepEqual(
      await ids('', { category: 'new_build' }),
      [visiblePines, visibleGrove, visibleOther, unlinked].sort(),
    );
    const map = await fetch(base + '/map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...selected, bounds: [37.5, 55.7, 37.7, 55.8] }),
    });
    assert.equal(map.status, 201);
    const { markers } = (await map.json()) as {
      markers: { listingIds: string[] }[];
    };
    assert.deepEqual(
      markers.flatMap(({ listingIds }) => listingIds),
      [visiblePines],
    );
    await pool.query('UPDATE organizations SET active=false WHERE id=$1', [
      developer,
    ]);
    assert.deepEqual(await ids('', selected), []);
    assert.deepEqual(
      await ids(`/projects?kind=complex&id=${pines.id}&${region}`),
      [],
    );
    await pool.query('UPDATE organizations SET active=true WHERE id=$1', [
      developer,
    ]);
    assert.deepEqual(await ids('', selected), [visiblePines]);
  } finally {
    try {
      if (indexCreated) await index.request('/' + index.alias + '-*', 'DELETE');
    } finally {
      await app.close();
      await pool.end();
    }
  }
});
