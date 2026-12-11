import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Operations } from './modules/operations/operations';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { Database } from './modules/database/database';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { hash } from './common/security';
import { Search, documentOf } from './modules/search/search';
import { SearchIndex } from './modules/search/index';
import { searchSchema, sortSpec } from './modules/search/contracts';
test('Phase 3 real PostgreSQL/PostGIS/OpenSearch HTTP acceptance', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await migrate(pool);
  const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile(),
    app = module.createNestApplication({ bodyParser: false, logger: false });
  configure(app);
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl(),
    search = app.get(Search),
    index = app.get(SearchIndex);
  const seller = randomUUID(),
    buyer = randomUUID(),
    stranger = randomUUID(),
    first = randomUUID(),
    second = randomUUID(),
    third = randomUUID();
  const secrets = new Map<string, string>([
    [seller, 's'.repeat(43)],
    [buyer, 'b'.repeat(43)],
    [stranger, 't'.repeat(43)],
  ]);
  async function call(
    path: string,
    method = 'POST',
    body?: unknown,
    actor?: string,
  ) {
    const response = await fetch(base + '/v1/' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(actor ? { Authorization: 'Bearer ' + secrets.get(actor) } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      data: (await response.json()) as Record<string, unknown>,
    };
  }
  try {
    for (const [id, role] of [
      [seller, 'owner'],
      [buyer, 'buyer'],
      [stranger, 'buyer'],
    ] as const) {
      await pool.query(
        'INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at) VALUES($1,$2,$3,$4,$5,now(),now())',
        [id, id + '@example.test', 'fixture-only', 'Phase3', role],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
        [id, hash(secrets.get(id!)!), hash('csrf')],
      );
    }
    for (const [id, price, lon, lat, rooms] of [
      [first, 10000000, 37.61, 55.75, 2],
      [second, 20000000, 37.7, 55.8, 3],
      [third, 30000000, 38.5, 56.5, 4],
    ] as const) {
      const address = randomUUID(),
        property = randomUUID(),
        source = randomUUID();
      await pool.query(
        "INSERT INTO addresses(id,formatted,locality,district,point) VALUES($1,$4,'Москва','Центр',ST_SetSRID(ST_MakePoint($2,$3),4326))",
        [address, lon, lat, 'Москва, Тверская, ' + (14 + rooms)],
      );
      await pool.query(
        "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,$4)",
        [
          property,
          seller,
          address,
          {
            area: 50,
            rooms,
            elevator: true,
            metro:
              id === first ? 'Тверская' : id === second ? 'Сокол' : 'Перово',
            metro_walk_minutes: rooms * 3,
          },
        ],
      );
      await pool.query(
        "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
        [source],
      );
      await pool.query(
        "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,description,status,published_at) VALUES($1,$2,$3,$4,'sale',$5,$6,$7,'published',now() - $8 * interval '1 hour')",
        [
          id,
          property,
          source,
          seller,
          price,
          id === first ? 'Квартира в ЖК «Речной парк»' : 'Квартира на Тверской',
          id === second
            ? 'Светлая квартира рядом с ЖК Речной парк и остановкой Тверская 16'
            : 'Светлая квартира',
          5 - rooms,
        ],
      );
    }
    // Exercise upgrading a pre-region strict index, not only clean index creation.
    const legacyMapping = structuredClone(
      (await import('./modules/search/index.js')).listingMapping,
    );
    delete (legacyMapping.mappings.properties as Record<string, unknown>)
      .region_code;
    delete (legacyMapping.mappings.properties as Record<string, unknown>)
      .developer_id;
    delete (legacyMapping.mappings.properties as Record<string, unknown>)
      .complex_id;
    for (const field of [
      'bonus_bumped_at',
      'sale_type',
      'prepayment',
      'has_photos',
    ])
      delete (legacyMapping.mappings.properties as Record<string, unknown>)[
        field
      ];
    await t.test(
      'bonus bump newest order uses real dates for old documents and keeps search_after compatible',
      async () => {
        const rankIndex = index.alias + '-bonus-rank';
        await index.request('/' + rankIndex, 'PUT', legacyMapping);
        const moments = [
          '2026-12-01T10:00:00Z',
          '2026-12-01T11:00:00Z',
          '2026-12-01T12:00:00Z',
        ] as const;
        async function query(bumps: boolean, after?: unknown[]) {
          const result = await index.request(
            '/' + rankIndex + '/_search',
            'POST',
            {
              sort: sortSpec('newest', bumps),
              _source: false,
              ...(after && { search_after: after }),
            },
          );
          return (result.hits as { hits: { _id: string; sort: unknown[] }[] })
            .hits;
        }
        try {
          await index.write(
            'a',
            '1',
            { id: 'a', published_at: moments[0] },
            rankIndex,
          );
          await index.write(
            'b',
            '1',
            { id: 'b', published_at: moments[1] },
            rankIndex,
          );
          await index.request('/' + rankIndex + '/_refresh', 'POST');
          const legacy = await query(false);
          assert.deepEqual(
            legacy.map(({ _id, sort }) => [_id, sort]),
            [
              ['b', [Date.parse(moments[1]), 'b']],
              ['a', [Date.parse(moments[0]), 'a']],
            ],
          );
          // A pre-upgrade index can accept the opted-in sorter before mapping expansion.
          assert.deepEqual(await query(true), legacy);
          await index.request('/' + rankIndex + '/_mapping', 'PUT', {
            properties: { bonus_bumped_at: { type: 'date' } },
          });
          await index.write(
            'a',
            '2',
            {
              id: 'a',
              published_at: moments[0],
              bonus_bumped_at: moments[2],
            },
            rankIndex,
          );
          await index.request('/' + rankIndex + '/_refresh', 'POST');
          const ranked = await query(true);
          assert.deepEqual(
            ranked.map(({ _id, sort }) => [_id, sort]),
            [
              ['a', [Date.parse(moments[2]), 'a']],
              ['b', [Date.parse(moments[1]), 'b']],
            ],
          );
          assert.deepEqual(await query(true, ranked[0]!.sort), ranked.slice(1));
          assert.deepEqual(await query(false), legacy);
        } finally {
          await index.request('/' + rankIndex, 'DELETE');
        }
      },
    );
    const legacyName = index.alias + '-legacy';
    await index.request('/' + legacyName, 'PUT', legacyMapping);
    await index.request('/_aliases', 'POST', {
      actions: [
        {
          add: { index: legacyName, alias: index.alias, is_write_index: true },
        },
      ],
    });
    await index.initialize();
    await pool.query(
      `UPDATE addresses a SET region_code=CASE WHEN l.id=$1 THEN 'moscow' ELSE 'moscow_oblast' END
       FROM properties p JOIN listings l ON l.property_id=p.id
       WHERE a.id=p.address_id AND l.id=ANY($2::uuid[])`,
      [first, [first, second]],
    );
    while (await search.sync()) {
      /* Drain durable batch. */
    }
    await t.test(
      'restored countryside URLs filter live sale stock by district, place, exact address and declared offer',
      async () => {
        const ids: string[] = [];
        const burla = '/altayskiy-kray/burlinskiy-rayon/selo-burla';
        const rubtsovsk =
          '/altayskiy-kray/gorodskoy-okrug-rubtsovsk/rubtsovsk/revolyutsionnaya-ulitsa';
        const shuya = '/ivanovskaya-oblast/gorodskoy-okrug-shuya';
        const bounds = [15, 35, 160, 75];
        const insert = async (
          region: string,
          district: string,
          city: string,
          address: string,
          category = 'house',
          offer?: 'part' | 'whole',
          deal = 'sale',
        ) => {
          const aid = randomUUID(),
            pid = randomUUID(),
            sid = randomUUID(),
            id = randomUUID();
          await pool.query(
            'INSERT INTO addresses(id,region_code,district,locality,formatted,point) VALUES($1,$2,$3,$4,$5,ST_SetSRID(ST_MakePoint(79,53),4326))',
            [aid, region, district, city, address],
          );
          await pool.query(
            'INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,$3,$4,$5)',
            [pid, seller, category, aid, { area: 82 }],
          );
          await pool.query(
            "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
            [sid],
          );
          await pool.query(
            "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,description,status,published_at,terms) VALUES($1,$2,$3,$4,$5,1000000,'Тестовый загородный объект','Описание тестового объекта','published',now(),$6)",
            [id, pid, sid, seller, deal, offer ? { houseOffer: offer } : {}],
          );
          ids.push(id);
          return id;
        };
        const sync = async () => {
          while (await search.sync()) {
            // Drain every batch before refreshing the index for these assertions.
          }
          await index.request('/' + index.alias + '/_refresh', 'POST');
        };
        const searchIds = async (key: string) => {
          const r = await call('search', 'POST', { ruralPath: key, limit: 50 });
          assert.equal(r.status, 201, JSON.stringify(r.data));
          return (r.data.items as { id: string }[]).map((x) => x.id).sort();
        };
        const hasCountryside = async () => {
          const response = await call('search/sitemap/partitions', 'GET');
          assert.equal(response.status, 200);
          return response.data.hasCountryside;
        };
        try {
          assert.equal(await hasCountryside(), false);
          const profiles = await call(
            'search/sitemap/partitions?scope=professionals',
            'GET',
          );
          assert.equal(profiles.status, 200);
          assert.deepEqual(profiles.data, {
            pageSize: 49999,
            cursors: [null],
            hasProfiles: false,
          });
          const one = await insert(
            'altai_krai',
            'Бурлинский р-н',
            'Бурла',
            'с. Бурла, ул. Северная, 7',
          );
          const two = await insert(
            'altai_krai',
            'БУРЛИНСКИЙ РАЙОН',
            'с. Бурла',
            'с. Бурла, улица Жуковского, дом 4',
            'land',
          );
          const town = await insert(
            'altai_krai',
            'Бурлинский район',
            'село Бурла',
            'село Бурла, ул. Новая, д. 8',
            'townhouse',
          );
          await insert(
            'altai_krai',
            'Другой район',
            'Бурла',
            'село Бурла, ул. Северная, 9',
          );
          await insert(
            'amur',
            'Бурлинский район',
            'Бурла',
            'село Бурла, ул. Северная, 8',
          );
          await insert(
            'altai_krai',
            'Бурлинский район',
            'Бурла',
            'село Бурла, ул. Северная, 6',
            'apartment',
          );
          const rental = await insert(
            'altai_krai',
            'Бурлинский район',
            'Бурла',
            'село Бурла, ул. Северная, 6',
            'house',
            undefined,
            'long_rent',
          );
          const rub = (address: string) =>
            insert(
              'altai_krai',
              'городской округ Рубцовск',
              'Рубцовск',
              address,
            );
          const house = await rub('г. Рубцовск, ул. Революционная, д. 37');
          const neighbor = await rub('г. Рубцовск, Революционная улица, 370');
          const variant = await rub('г. Рубцовск, ул. Революционная, 37А');
          const building = await rub(
            'г. Рубцовск, ул. Революционная, 37, корпус 2',
          );
          await rub('г. Рубцовск, Малая Революционная улица, 37');
          const part = await insert(
            'ivanovo',
            'городской округ Шуя',
            'Шуя',
            'ул. Школьная, 1',
            'house',
            'part',
          );
          const whole = await insert(
            'ivanovo',
            'городской округ Шуя',
            'Шуя',
            'ул. Школьная, 2',
            'house',
            'whole',
          );
          const houseAttributes = {
            window_view: 'Во двор',
            land_status: 'ИЖС',
            electricity: true,
            gas_supply: true,
            water_supply: true,
            sewerage: true,
            heating: false,
          };
          await pool.query(
            'UPDATE properties p SET attributes=p.attributes || $2::jsonb FROM listings l WHERE l.id=$1 AND p.id=l.property_id',
            [one, JSON.stringify(houseAttributes)],
          );
          await pool.query(
            'UPDATE listings SET terms=terms || CASE WHEN id=$1 THEN \'{"saleType":"direct"}\'::jsonb ELSE \'{"prepayment":"1 месяц"}\'::jsonb END WHERE id IN ($1,$2)',
            [one, rental],
          );
          await sync();
          for (const [definition, id] of [
            [
              {
                ruralPath: burla,
                category: 'house',
                dealType: 'sale',
                saleType: 'direct',
                attributes: houseAttributes,
              },
              one,
            ],
            [
              {
                category: 'house',
                dealType: 'long_rent',
                prepayment: '1 месяц',
              },
              rental,
            ],
          ] as const) {
            const results = await call('search', 'POST', definition);
            assert.equal(results.status, 201);
            assert.deepEqual(
              (results.data.items as { id: string }[]).map(
                (listing) => listing.id,
              ),
              [id],
            );
            assert.deepEqual(
              await search.savedSearchMatches(searchSchema.parse(definition), [
                one,
                rental,
                two,
              ]),
              { matched: [id], waiting: [] },
            );
          }
          assert.deepEqual(await searchIds(burla), [one, two, town].sort());
          assert.deepEqual(await searchIds(burla + '/severnaya-ulitsa'), [one]);
          assert.deepEqual(
            await searchIds(rubtsovsk),
            [house, neighbor, variant, building].sort(),
          );
          assert.deepEqual(await searchIds(rubtsovsk + '/37'), [house]);
          assert.deepEqual(await searchIds(shuya + '/chast_doma'), [part]);
          assert.deepEqual(await searchIds(shuya + '/dom'), [whole]);
          const selection = await call('search/selection', 'POST', {
            ids: [house, neighbor, two],
            definition: { ruralPath: rubtsovsk + '/37' },
          });
          assert.equal(selection.status, 201);
          assert.deepEqual(
            (selection.data.items as { id: string }[]).map((x) => x.id),
            [house],
          );
          const map = await call('search/map', 'POST', {
            ruralPath: burla,
            bounds,
          });
          assert.equal(map.status, 201);
          assert.deepEqual(
            (map.data.markers as { listingIds: string[] }[])
              .flatMap((x) => x.listingIds)
              .sort(),
            [one, two, town].sort(),
          );
          const folder = await call(
            'search/countryside?path=' +
              encodeURIComponent(shuya + '/chast_doma'),
            'GET',
          );
          assert.equal(folder.status, 200);
          assert.equal(
            (folder.data.breadcrumbs as { name: string }[]).at(-1)?.name,
            'Часть дома',
          );
          const saved = await call(
            'account/saved-searches',
            'POST',
            {
              name: 'Поиск загородного дома',
              definition: { ruralPath: rubtsovsk + '/37' },
            },
            buyer,
          );
          assert.equal(saved.status, 201);
          assert.deepEqual(
            await searchIds(
              (saved.data.definition as { ruralPath: string }).ruralPath,
            ),
            [house],
          );
          await call(
            'account/saved-searches/' + saved.data.id,
            'DELETE',
            undefined,
            buyer,
          );
          const inventory = async () =>
            (await call('search/countryside/inventory', 'GET')).data
              .paths as string[];
          const paths = await inventory();
          assert.ok(paths.includes('/'));
          assert.equal(await hasCountryside(), true);
          assert.ok(paths.includes(burla));
          assert.ok(paths.includes(rubtsovsk + '/37'));
          assert.ok(paths.includes(shuya + '/chast_doma'));
          assert.equal(
            (await call('search/countryside?path=/unknown-section', 'GET'))
              .status,
            404,
          );
          assert.equal(
            (await call('search', 'POST', { ruralPath: '/unknown-section' }))
              .status,
            400,
          );
          await pool.query(
            "UPDATE listings SET status='paused' WHERE id=ANY($1::uuid[])",
            [[house, part]],
          );
          assert.deepEqual(await searchIds(shuya + '/chast_doma'), []);
          assert.deepEqual(await searchIds(rubtsovsk + '/37'), []);
          const updated = await inventory();
          assert.ok(!updated.includes(rubtsovsk + '/37'));
          assert.ok(!updated.includes(shuya + '/chast_doma'));
          assert.ok(updated.includes(shuya + '/dom'));
          await pool.query(
            "UPDATE listings SET status='paused' WHERE id=ANY($1::uuid[]) AND deal_type='sale'",
            [ids],
          );
          const publicListings = await pool.query(
            'SELECT id FROM public_search_listings WHERE id=ANY($1::uuid[])',
            [[first, rental]],
          );
          assert.equal(publicListings.rowCount, 2);
          assert.deepEqual(await inventory(), []);
          assert.equal(await hasCountryside(), false);
        } finally {
          if (ids.length)
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
          await sync();
        }
      },
    );

    await t.test(
      'regional catalog inventory follows publication, apartment type, tenancy and region',
      async () => {
        const inventory = async () => {
          const response = await call('search/region-counts', 'GET');
          assert.equal(response.status, 200);
          return response.data as unknown as {
            items: {
              code: string;
              count: number;
              apartmentsForSale: number;
              apartmentsForRent: number;
            }[];
            totals: { sale: number; longRent: number };
          };
        };
        const before = await inventory();
        const baseRegion = before.items.find((item) => item.code === 'moscow')!;
        assert.ok(baseRegion.apartmentsForSale > 0);
        assert.equal(before.totals.sale, 3);
        const state = async () => {
          const current = await inventory();
          return {
            row: current.items.find((item) => item.code === 'moscow')!,
            totals: current.totals,
          };
        };
        try {
          await pool.query(
            "UPDATE listings SET deal_type='long_rent' WHERE id=$1",
            [first],
          );
          let current = await state();
          assert.equal(current.row.count, baseRegion.count);
          assert.equal(
            current.row.apartmentsForSale,
            baseRegion.apartmentsForSale - 1,
          );
          assert.equal(
            current.row.apartmentsForRent,
            baseRegion.apartmentsForRent + 1,
          );
          assert.deepEqual(current.totals, {
            sale: before.totals.sale - 1,
            longRent: before.totals.longRent + 1,
          });
          await pool.query(
            "UPDATE listings SET deal_type='short_rent' WHERE id=$1",
            [first],
          );
          current = await state();
          assert.equal(
            current.row.apartmentsForRent,
            baseRegion.apartmentsForRent,
          );
          assert.equal(current.row.count, baseRegion.count);
          await pool.query("UPDATE listings SET status='paused' WHERE id=$1", [
            first,
          ]);
          current = await state();
          assert.equal(current.row.count, baseRegion.count - 1);
          assert.deepEqual(current.totals, {
            sale: before.totals.sale - 1,
            longRent: before.totals.longRent,
          });
          const detail = await call('listings/' + second + '/public', 'GET');
          assert.equal(detail.status, 200);
          assert.equal(
            (detail.data.property as { region_code: string }).region_code,
            'moscow_oblast',
          );
        } finally {
          await pool.query(
            "UPDATE listings SET status='published',deal_type='sale' WHERE id=$1",
            [first],
          );
        }
      },
    );
    await t.test(
      'Restored cookie session recovers CSRF for authenticated public search',
      async () => {
        const cookie = 'raui_session=' + secrets.get(buyer)!;
        const recovered = await fetch(base + '/v1/auth/csrf', {
          headers: { Cookie: cookie },
        });
        assert.equal(recovered.status, 200);
        const { csrfToken } = (await recovered.json()) as { csrfToken: string };
        const response = await fetch(base + '/v1/search', {
          method: 'POST',
          headers: {
            Cookie: cookie,
            Origin: process.env.WEB_ORIGIN!,
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken,
          },
          body: JSON.stringify({ category: 'apartment' }),
        });
        assert.equal(response.status, 201);
        const result = (await response.json()) as { items: { id: string }[] };
        assert.equal(result.items.length, 3);
      },
    );
    await t.test(
      'region filters isolate list, map and selection; stale index cannot bypass live assignment',
      async () => {
        assert.equal(
          (
            await call(
              'account/saved-searches',
              'POST',
              { name: 'Unknown', definition: { regionCode: 'unknown' } },
              buyer,
            )
          ).status,
          400,
        );
        const savedRegion = await call(
          'account/saved-searches',
          'POST',
          { name: 'Moscow', definition: { regionCode: 'moscow' } },
          buyer,
        );
        assert.equal(savedRegion.status, 201);
        assert.equal(
          (savedRegion.data.definition as { regionCode: string }).regionCode,
          'moscow',
        );
        const ids = (r: { data: Record<string, unknown> }) =>
          (r.data.items as { id: string }[]).map((x) => x.id).sort();
        assert.deepEqual(
          ids(await call('search', 'POST', {})),
          [first, second, third].sort(),
        );
        assert.deepEqual(
          ids(await call('search', 'POST', { regionCode: 'moscow' })),
          [first],
        );
        assert.deepEqual(
          ids(await call('search', 'POST', { regionCode: 'moscow_oblast' })),
          [second],
        );
        const map = await call('search/map', 'POST', {
          regionCode: 'moscow_oblast',
          bounds: [37, 55, 39, 57],
        });
        assert.deepEqual(map.data.extent, [37.7, 55.8, 37.7, 55.8]);
        const broad = await call('search/map', 'POST', {
          bounds: [-180, -90, 180, 90],
          limit: 1,
        });
        assert.deepEqual(broad.data.extent, [37.61, 55.75, 38.5, 56.5]);
        assert.deepEqual(
          (map.data.markers as { listingIds: string[] }[]).flatMap(
            (x) => x.listingIds,
          ),
          [second],
        );
        const selection = await call('search/selection', 'POST', {
          ids: [first, second, third],
          definition: { regionCode: 'moscow' },
        });
        assert.deepEqual(ids(selection), [first]);
        assert.equal(selection.data.total, 1);
        const emptySelection = await call('search/selection', 'POST', {
          ids: [second, third],
          definition: { regionCode: 'moscow' },
        });
        assert.deepEqual(ids(emptySelection), []);
        assert.equal(emptySelection.data.total, 0);
        for (const regionCode of ['unknown', '../secret'])
          assert.equal(
            (await call('search', 'POST', { regionCode })).status,
            400,
          );
        const paged = await call('search', 'POST', {
          regionCode: 'moscow',
          limit: 1,
        });
        assert.equal(
          (
            await call('search', 'POST', {
              regionCode: 'moscow_oblast',
              limit: 1,
              cursor: paged.data.cursor,
            })
          ).status,
          400,
        );
        await pool.query(
          `UPDATE addresses a SET region_code='moscow_oblast' FROM properties p JOIN listings l ON l.property_id=p.id WHERE a.id=p.address_id AND l.id=$1`,
          [first],
        );
        assert.deepEqual(
          ids(await call('search', 'POST', { regionCode: 'moscow' })),
          [],
        );
        const hidden = await call('search/map', 'POST', {
          regionCode: 'moscow',
          bounds: [-180, -90, 180, 90],
        });
        assert.equal(hidden.data.extent, null);
        while (await search.sync()) {
          /* replay changed address */
        }
        assert.deepEqual(
          ids(await call('search', 'POST', { regionCode: 'moscow_oblast' })),
          [first, second].sort(),
        );
        await pool.query(
          `UPDATE addresses a SET region_code='moscow' FROM properties p JOIN listings l ON l.property_id=p.id WHERE a.id=p.address_id AND l.id=$1`,
          [first],
        );
        while (await search.sync()) {
          /* restore fixture */
        }
      },
    );
    await t.test(
      'metro selection matches either station once, paginates and keeps walking and map filters',
      async () => {
        const definition = {
          metroStations: ['Тверская', 'Сокол', 'Сокол'],
          sort: 'price_asc',
        };
        const ids = (result: Awaited<ReturnType<typeof call>>) => {
          assert.equal(result.status, 201, JSON.stringify(result.data));
          return (result.data.items as { id: string }[]).map(({ id }) => id);
        };
        assert.deepEqual(ids(await call('search', 'POST', definition)), [
          first,
          second,
        ]);
        const page = await call('search', 'POST', { ...definition, limit: 1 });
        assert.deepEqual(ids(page), [first]);
        assert.ok(page.data.cursor);
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              ...definition,
              limit: 1,
              cursor: page.data.cursor,
            }),
          ),
          [second],
        );
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              ...definition,
              attributes: { metro_walk_minutes: { max: 7 } },
            }),
          ),
          [first],
        );
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              metroStations: ['Новокосино', 'Таганская'],
            }),
          ),
          [],
        );
        assert.deepEqual(
          ids(
            await call('search', 'POST', { attributes: { metro: 'Тверская' } }),
          ),
          [first],
        );
        const selection = await call('search/selection', 'POST', {
          ids: [first, second, third],
          definition,
        });
        assert.deepEqual(ids(selection).sort(), [first, second].sort());
      },
    );
    await t.test(
      'search text, typo, nested filters, price per m², sort and bound cursors',
      async () => {
        const r = await call('search', 'POST', {
          q: 'квртира',
          price: { min: 9000000, max: 22000000 },
          attributes: { rooms: { min: 2 }, elevator: true },
          sort: 'price_asc',
          limit: 1,
        });
        assert.equal(r.status, 201);
        const items = r.data.items as { id: string }[];
        assert.equal(items[0]!.id, first);
        assert.equal(r.data.total, 2);
        assert.ok(r.data.cursor);
        const next = await call('search', 'POST', {
          q: 'квртира',
          price: { min: 9000000, max: 22000000 },
          attributes: { rooms: { min: 2 }, elevator: true },
          sort: 'price_asc',
          limit: 1,
          cursor: r.data.cursor,
        });
        assert.equal((next.data.items as { id: string }[])[0]!.id, second);
        assert.equal(
          (await call('search', 'POST', { cursor: r.data.cursor })).status,
          400,
        );
        assert.equal(
          (await call('search', 'POST', { pricePerM2: { max: 210000 } })).data
            .total,
          1,
        );
      },
    );
    await t.test(
      'exact addresses and complex titles outrank mentions; manual sorting, cluster selection and pagination agree',
      async () => {
        const ids = (response: Awaited<ReturnType<typeof call>>) => {
          assert.equal(response.status, 201);
          return (response.data.items as { id: string }[]).map((row) => row.id);
        };
        const address = { q: 'Тверская 16' };
        for (const q of [
          address.q,
          'Твеская 16',
          'ЖК Речной парк',
          'Квартира Тверская 16',
        ]) {
          assert.equal(ids(await call('search', 'POST', { q }))[0], first, q);
        }
        const result = await call('search', 'POST', { ...address, limit: 1 });
        assert.deepEqual(ids(result), [first]);
        assert.ok(result.data.cursor);
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              ...address,
              limit: 1,
              cursor: result.data.cursor,
            }),
          ),
          [second],
        );
        assert.deepEqual(
          ids(await call('search', 'POST', { ...address, sort: 'newest' })),
          [second, first],
        );
        assert.deepEqual(
          ids(await call('search', 'POST', { ...address, sort: 'price_desc' })),
          [second, first],
        );
        const oldPage = await call('search', 'POST', {
          ...address,
          sort: 'newest',
          limit: 1,
        });
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              ...address,
              limit: 1,
              cursor: oldPage.data.cursor,
            }),
          ),
          [first],
        );
        assert.equal(
          (
            await call('search', 'POST', {
              ...address,
              sort: 'relevance',
              limit: 1,
              cursor: oldPage.data.cursor,
            })
          ).status,
          400,
        );
        assert.deepEqual(ids(await call('search', 'POST', {})), [
          third,
          second,
          first,
        ]);
        const onMap = (definition: Record<string, unknown>) =>
          call('search/selection', 'POST', {
            ids: [third, second, first],
            definition,
          });
        assert.deepEqual(ids(await onMap(address)), [first, second]);
        assert.deepEqual(ids(await onMap({ ...address, sort: 'newest' })), [
          second,
          first,
        ]);
        assert.deepEqual(
          ids(await onMap({ ...address, regionCode: 'moscow' })),
          [first],
        );
      },
    );
    await t.test(
      'map/list bounds, polygon and correct manual coordinates',
      async () => {
        const bounds = [37.5, 55.6, 37.8, 55.9];
        const list = await call('search', 'POST', { bounds });
        assert.equal((list.data.items as unknown[]).length, 2);
        const map = await call('search/map', 'POST', { bounds });
        assert.equal(map.data.matched, 2);
        const grouped = await call('search/map', 'POST', {
          bounds: [-179, -85, 179, 85],
        });
        const sameCell = (
          grouped.data.markers as { id: string; listingIds: string[] }[]
        ).find((marker) => marker.listingIds.includes(first));
        assert.ok(sameCell);
        assert.ok(sameCell.listingIds.includes(second));
        assert.deepEqual(sameCell.listingIds, [...sameCell.listingIds].sort());
        assert.equal(sameCell.id, sameCell.listingIds[0]);
        const ids = (map.data.markers as { listingIds: string[] }[]).flatMap(
          (m) => m.listingIds,
        );
        assert.deepEqual(ids.sort(), [first, second].sort());
        const selection = await call('search/selection', 'POST', {
          ids,
          definition: { bounds },
        });
        assert.equal((selection.data.items as unknown[]).length, 2);
        const polygon = [
          [37.6, 55.7],
          [37.65, 55.7],
          [37.65, 55.78],
          [37.6, 55.78],
          [37.6, 55.7],
        ];
        assert.equal(
          (await call('search/map', 'POST', { polygon })).data.matched,
          1,
        );
        assert.equal((await call('search', 'POST', { polygon })).data.total, 1);
      },
    );
    await t.test(
      'photo filtering shares eligible small public photos across list, map, selection and saved matching',
      async () => {
        const ids = Array.from({ length: 6 }, () => randomUUID());
        const photosOnly = searchSchema.parse({ hasPhotos: true });
        const sync = async () => {
          while (await search.sync()) {
            /* Drain durable media updates. */
          }
        };
        const matched = (result: { data: Record<string, unknown> }) =>
          (result.data.items as { id: string }[]).map(({ id }) => id);
        try {
          for (let i = 0; i < ids.length; i++) {
            await pool.query(
              `INSERT INTO media(id,listing_id,uploaded_by,kind,original_key,mime,state,variants,feed_photo_position)
             VALUES ($1,$2,$3,$4,$5,'image/webp',$6,$7,$8)`,
              [
                ids[i],
                i < 2 ? first : second,
                seller,
                i === 2 ? 'floor_plan' : 'photo',
                'private-original/' + ids[i],
                i === 3 ? 'queued' : 'ready',
                i === 4
                  ? {}
                  : i === 5
                    ? { small: { key: ' ', mime: 'image/webp' } }
                    : {
                        small: {
                          width: 100,
                          height: 80,
                          mime: 'image/webp',
                          key: 'private-small',
                        },
                      },
                i === 0 ? 1 : i === 1 ? 0 : null,
              ],
            );
          }
          await sync();
          for (const res of [
            await call('search', 'POST', { hasPhotos: true }),
            await call('search/selection', 'POST', {
              ids: [first, second],
              definition: { hasPhotos: true },
            }),
          ]) {
            assert.equal(res.status, 201);
            assert.deepEqual(matched(res), [first]);
            const row = (
              res.data.items as {
                id: string;
                media: { id: string; url: string }[];
                photoCount: number;
              }[]
            ).find((x) => x.id === first)!;
            assert.equal(row.photoCount, 2);
            assert.deepEqual(
              row.media,
              [ids[1], ids[0]].map((id) => ({
                id,
                url: '/v1/media/' + id + '/small',
              })),
            );
            assert.doesNotMatch(
              JSON.stringify(row),
              /private-small|private-original|has_photos/,
            );
          }
          assert.ok(
            matched(
              await call('search', 'POST', { hasPhotos: false }),
            ).includes(second),
          );
          const map = await call('search/map', 'POST', {
            hasPhotos: true,
            bounds: [37, 55, 39, 57],
          });
          assert.equal(map.data.matched, 1);
          assert.deepEqual(
            await search.savedSearchMatches(photosOnly, [first, second]),
            {
              matched: [first],
              waiting: [],
            },
          );
          await pool.query("UPDATE media SET state='ready' WHERE id=$1", [
            ids[3],
          ]);
          assert.deepEqual(
            await search.savedSearchMatches(photosOnly, [second]),
            {
              matched: [],
              waiting: [second],
            },
          );
          await sync();
          assert.deepEqual(
            await search.savedSearchMatches(photosOnly, [second]),
            {
              matched: [second],
              waiting: [],
            },
          );
          await pool.query('DELETE FROM media WHERE id=$1', [ids[3]]);
          assert.deepEqual(
            matched(await call('search', 'POST', { hasPhotos: true })),
            [first],
          );
        } finally {
          await pool.query('DELETE FROM media WHERE id=ANY($1::uuid[])', [ids]);
          await sync();
        }
      },
    );
    await t.test(
      'bonus highlight is public and the showcase only returns live regional cards with photos',
      async () => {
        const coverId = randomUUID();
        const { address_id, region_code } = (
          await pool.query<{
            address_id: string;
            region_code: string | null;
          }>(
            `SELECT a.id AS address_id, a.region_code FROM listings l
           JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id WHERE l.id=$1`,
            [first],
          )
        ).rows[0]!;
        await pool.query(
          'INSERT INTO bonus_promotion_balances (user_id,balance) VALUES ($1,10000) ON CONFLICT (user_id) DO NOTHING',
          [seller],
        );
        const { rows: activations } = await pool.query<{ id: string }>(
          `WITH bonus_values(kind, cost, region_code) AS (VALUES ('highlight',100,NULL),('showcase',300,'moscow'))
         INSERT INTO bonus_promotion_activations (user_id,listing_id,kind,cost,started_at,ends_at,region_code)
         SELECT $1,$2,kind,cost,statement_timestamp(),statement_timestamp()+interval '7 days',region_code FROM bonus_values
         RETURNING id`,
          [seller, first],
        );
        try {
          await pool.query(
            "UPDATE addresses SET region_code='moscow' WHERE id=$1",
            [address_id],
          );
          await search.sync();
          const detail = await call(`listings/${first}/public`, 'GET');
          assert.equal(detail.status, 200);
          assert.equal(typeof detail.data.bonusHighlightUntil, 'string');
          const list = await call('search', 'POST', {});
          const card = (
            list.data.items as { id: string; bonusHighlightUntil?: string }[]
          ).find(({ id }) => id === first);
          assert.equal(
            card?.bonusHighlightUntil,
            detail.data.bonusHighlightUntil,
          );
          assert.equal(
            (await call('search/recent?regionCode=moscow', 'GET')).data
              .showcase,
            undefined,
          );
          await pool.query(
            `INSERT INTO media (id,listing_id,uploaded_by,kind,original_key,mime,state,variants)
           VALUES ($1,$2,$3,'photo',$4,'image/webp','ready',$5)`,
            [
              coverId,
              first,
              seller,
              'original/' + coverId,
              {
                small: {
                  width: 100,
                  height: 80,
                  mime: 'image/webp',
                  key: 'preview/' + coverId,
                },
              },
            ],
          );
          const feed = await call('search/recent?regionCode=moscow', 'GET');
          assert.equal(feed.status, 200);
          assert.deepEqual(
            (feed.data.showcase as { id: string }[]).map(({ id }) => id),
            [first],
          );
          assert.equal(
            (await call('search/recent?regionCode=moscow_oblast', 'GET')).data
              .showcase,
            undefined,
          );
        } finally {
          await pool.query('DELETE FROM media WHERE id=$1', [coverId]);
          await pool.query(
            'DELETE FROM bonus_promotion_activations WHERE id=ANY($1::uuid[])',
            [activations.map(({ id }) => id)],
          );
          await pool.query('UPDATE addresses SET region_code=$2 WHERE id=$1', [
            address_id,
            region_code,
          ]);
          await search.sync();
        }
      },
    );
    await t.test(
      'search page database work stays batched as result count grows',
      async () => {
        const db = app.get(Database);
        let queries = 0;
        const acquire = () => {
          queries++;
        };
        db.pool.on('acquire', acquire);
        try {
          const result = await call('search', 'POST', { limit: 50 });
          assert.equal((result.data.items as unknown[]).length, 3);
          assert.ok(
            queries <= 3,
            'Rate limit + public projection + one batched media query',
          );
        } finally {
          db.pool.removeListener('acquire', acquire);
        }
      },
    );
    await t.test(
      'public detail and batched results never reveal seller identities',
      async () => {
        const detail = await call('listings/' + first + '/public', 'GET');
        assert.equal(detail.status, 200);
        assert.doesNotMatch(
          JSON.stringify(detail.data),
          new RegExp(seller + '|password_hash|email|original_key'),
        );
      },
    );
    await t.test(
      'favorites, comparison, recent, saved CRUD isolate owners',
      async () => {
        assert.equal(
          (
            await call('account/collections/favorite', 'POST', {
              listingId: first,
            })
          ).status,
          401,
        );
        for (const kind of ['favorite', 'compare', 'recent'])
          assert.equal(
            (
              await call(
                'account/collections/' + kind,
                'POST',
                { listingId: first },
                buyer,
              )
            ).status,
            201,
          );
        assert.equal(
          (
            (
              await call(
                'account/collections/favorite',
                'GET',
                undefined,
                buyer,
              )
            ).data.items as unknown[]
          ).length,
          1,
        );
        assert.equal(
          (
            (
              await call(
                'account/collections/favorite',
                'GET',
                undefined,
                stranger,
              )
            ).data.items as unknown[]
          ).length,
          0,
        );
        const saved = await call(
          'account/saved-searches',
          'POST',
          {
            name: 'Москва',
            definition: { locality: 'Москва', price: { max: 20000000 } },
          },
          buyer,
        );
        assert.equal(saved.status, 201);
        const id = saved.data.id;
        assert.equal(
          (
            await call(
              'account/saved-searches/' + id,
              'PATCH',
              { name: 'Чужой', definition: {} },
              stranger,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              'account/saved-searches/' + id,
              'DELETE',
              undefined,
              stranger,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              'account/saved-searches/' + id,
              'PATCH',
              { name: 'Мой новый поиск', definition: {} },
              buyer,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              'account/saved-searches/' + id,
              'DELETE',
              undefined,
              buyer,
            )
          ).status,
          200,
        );
      },
    );
    await t.test(
      'threads/messages/notifications have participant-only authorization',
      async () => {
        const inquiry = await call(
          'account/inquiries/' + first,
          'POST',
          { body: 'Когда можно посмотреть?' },
          buyer,
        );
        assert.equal(inquiry.status, 201);
        const id = inquiry.data.threadId as string;
        assert.equal(
          (
            await call(
              'account/threads/' + id + '/messages',
              'GET',
              undefined,
              stranger,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              'account/threads/' + id + '/messages',
              'POST',
              { body: 'Чужой' },
              stranger,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              'account/threads/' + id + '/messages',
              'POST',
              { body: 'Завтра' },
              seller,
            )
          ).status,
          201,
        );
        const notifications = await call(
          'account/notifications',
          'GET',
          undefined,
          buyer,
        );
        const n = (notifications.data.items as { id: string }[])[0]!;
        assert.ok(n);
        assert.equal(
          (
            await call(
              'account/notifications/' + n.id + '/read',
              'POST',
              {},
              stranger,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              'account/notifications/' + n.id + '/read',
              'POST',
              {},
              buyer,
            )
          ).status,
          201,
        );
        assert.equal(
          (
            await call(
              'account/preferences',
              'PATCH',
              { in_app: true, email: true, sms: false, push: false },
              buyer,
            )
          ).status,
          200,
        );
        await call(
          'account/threads/' + id + '/messages',
          'POST',
          { body: 'Ещё один ответ' },
          seller,
        );
        assert.equal(
          Number(
            (
              await pool.query(
                "SELECT count(*) FROM notification_outbox WHERE channel='email'",
              )
            ).rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test('incoming inquiries page newest first', async (paging) => {
      const {
        rows: [original],
      } = await pool.query<{ id: string }>(
        'SELECT id FROM inquiry_threads WHERE listing_id=$1 AND buyer_id=$2',
        [first, buyer],
      );
      const older = '10000000-0000-4000-8000-000000000001';
      const newest = '20000000-0000-4000-8000-000000000002';
      const sameTime = '30000000-0000-4000-8000-000000000003';
      await pool.query(
        `INSERT INTO inquiry_threads(id,listing_id,buyer_id,seller_id,created_at)
         VALUES($1,$4,$6,$8,now()+interval '1 hour'),
               ($2,$4,$7,$8,now()+interval '2 hours'),
               ($3,$5,$6,$8,now()+interval '1 hour')`,
        [older, newest, sameTime, second, third, buyer, stranger, seller],
      );
      // The tombstone scenario later deletes the third listing.
      paging.after(async () => {
        await pool.query(
          'DELETE FROM inquiry_threads WHERE id=ANY($1::uuid[])',
          [[older, newest, sameTime]],
        );
      });
      const incoming = 'account/threads?direction=incoming&limit=2';
      const page = await call(incoming, 'GET', undefined, seller);
      assert.equal(page.status, 200);
      assert.deepEqual(
        (page.data.items as { id: string }[]).map(({ id }) => id),
        [newest, sameTime],
      );
      assert.equal(page.data.cursor, sameTime);
      const next = await call(
        incoming + '&after=' + page.data.cursor,
        'GET',
        undefined,
        seller,
      );
      assert.equal(next.status, 200);
      assert.deepEqual(
        (next.data.items as { id: string }[]).map(({ id }) => id),
        [older, original!.id],
      );
      const foreign = await call(
        incoming + '&after=' + page.data.cursor,
        'GET',
        undefined,
        buyer,
      );
      assert.equal(foreign.status, 200);
      assert.deepEqual(foreign.data, { items: [], cursor: null });
    });
    await t.test(
      'stale index cannot leak revoked sellers or changed price, and reconciliation repairs it',
      async () => {
        await pool.query('UPDATE listings SET price=50000000 WHERE id=$1', [
          first,
        ]);
        const stale = await call('search', 'POST', {
          price: { max: 11000000 },
        });
        assert.equal((stale.data.items as unknown[]).length, 0);
        await pool.query('UPDATE users SET active=false WHERE id=$1', [seller]);
        assert.equal(
          ((await call('search', 'POST', {})).data.items as unknown[]).length,
          0,
        );
        assert.equal(
          (await call('listings/' + first + '/public', 'GET')).status,
          404,
        );
        while (await search.sync()) {
          /* Drain durable batch. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 0);
        assert.equal(
          (
            (
              await call('search/selection', 'POST', {
                ids: [first],
                definition: {},
              })
            ).data.items as unknown[]
          ).length,
          0,
        );
        await pool.query('UPDATE users SET active=true WHERE id=$1', [seller]);
        await search.reconcile();
        while (await search.sync()) {
          /* Drain durable batch. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 3);
      },
    );
    await t.test(
      'organization and membership revocation are enforced before index synchronization',
      async () => {
        const organization = randomUUID();
        await pool.query(
          "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Search privacy','agency',$2)",
          [organization, seller],
        );
        await pool.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
          [organization, seller],
        );
        await pool.query('UPDATE listings SET organization_id=$1 WHERE id=$2', [
          organization,
          first,
        ]);
        while (await search.sync()) {
          /* Drain. */
        }
        await pool.query(
          'UPDATE memberships SET active=false WHERE organization_id=$1',
          [organization],
        );
        assert.equal(
          (
            (
              await call('search/selection', 'POST', {
                ids: [first],
                definition: {},
              })
            ).data.items as unknown[]
          ).length,
          0,
        );
        await pool.query(
          'UPDATE memberships SET active=true WHERE organization_id=$1',
          [organization],
        );
        await pool.query('UPDATE organizations SET active=false WHERE id=$1', [
          organization,
        ]);
        assert.equal(
          (
            (
              await call('search/selection', 'POST', {
                ids: [first],
                definition: {},
              })
            ).data.items as unknown[]
          ).length,
          0,
        );
        await pool.query('UPDATE organizations SET active=true WHERE id=$1', [
          organization,
        ]);
        while (await search.sync()) {
          /* Drain. */
        }
        assert.equal(
          (
            (
              await call('search/selection', 'POST', {
                ids: [first],
                definition: {},
              })
            ).data.items as unknown[]
          ).length,
          1,
        );
      },
    );
    await t.test(
      'versioned alias reindex and orphan reconciliation',
      async () => {
        const orphan = randomUUID();
        const row = (await search.publicRows())[0]!;
        await index.write(orphan, '1', { ...documentOf(row), id: orphan });
        await index.request('/' + index.alias + '/_refresh', 'POST');
        await search.reconcile();
        while (await search.sync()) {
          /* Drain. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 3);
        const old = Object.keys(await index.request('/' + index.alias));
        const next = await search.reindex();
        assert.ok(next.includes('-v3-'));
        assert.deepEqual(Object.keys(await index.request('/' + index.alias)), [
          next,
        ]);
        assert.equal((await call('search', 'POST', {})).data.total, 3);
        assert.ok(await index.request('/' + old[0]));
      },
    );
    await t.test(
      'pause/archive/delete tombstones, job fencing and safe invalid payloads',
      async () => {
        await pool.query("UPDATE listings SET status='paused' WHERE id=$1", [
          second,
        ]);
        while (await search.sync()) {
          /* Drain durable batch. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 2);
        await pool.query("UPDATE listings SET status='archived' WHERE id=$1", [
          third,
        ]);
        while (await search.sync()) {
          /* Drain durable batch. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 1);
        await pool.query('DELETE FROM listings WHERE id=$1', [third]);
        while (await search.sync()) {
          /* Drain durable batch. */
        }
        assert.equal((await call('search', 'POST', {})).data.total, 1);
        assert.equal(
          (await call('search', 'POST', { attributes: { password: 'secret' } }))
            .status,
          400,
        );
      },
    );
    await t.test(
      'Search queue age survives repeated listing writes and reconciliation',
      async () => {
        await pool.query(
          "UPDATE listings SET title=title||' first change' WHERE id=$1",
          [first],
        );
        await pool.query(
          "UPDATE search_jobs SET updated_at=now()-interval '10 minutes' WHERE listing_id=$1",
          [first],
        );
        // Compatible backfill is tested separately; here initialize first-enqueue
        // age only if the new column exists, so old code fails on the metric itself.
        const column = await pool.query(
          "SELECT 1 FROM information_schema.columns WHERE table_name='search_jobs' AND column_name='enqueued_at'",
        );
        if (column.rowCount)
          await pool.query(
            'UPDATE search_jobs SET enqueued_at=updated_at WHERE listing_id=$1',
            [first],
          );
        await pool.query(
          "UPDATE listings SET title=title||' later change' WHERE id=$1",
          [first],
        );
        const before = await app.get(Operations).snapshot();
        const queue = before.queues.find((q) => q.queue === 'search');
        assert.ok(Number(queue!.oldest_seconds) >= 599);
        await search.reconcile();
        const after = await app.get(Operations).snapshot();
        assert.ok(
          Number(
            after.queues.find((q) => q.queue === 'search')!.oldest_seconds,
          ) >= 599,
        );
      },
    );
    await t.test(
      'Sitemap shards cover more than fifty thousand eligible listings without truncation',
      async () => {
        await pool.query(
          `INSERT INTO listings(property_id,source_id,seller_id,deal_type,price,title,status,published_at)
         SELECT l.property_id,l.source_id,l.seller_id,'sale',10000000,'RC sitemap fixture','published',now()
         FROM listings l CROSS JOIN generate_series(1,50000) WHERE l.id=$1`,
          [first],
        );
        const firstResponse = await fetch(base + '/v1/search/sitemap');
        assert.equal(firstResponse.status, 200);
        const initial = (await firstResponse.json()) as { id: string }[];
        assert.equal(initial.length, 49999, 'Reserve one URL for the homepage');
        const response = await fetch(base + '/v1/search/sitemap/partitions');
        assert.equal(response.status, 200);
        const partitions = (await response.json()) as {
          pageSize: number;
          cursors: (string | null)[];
        };
        assert.equal(partitions.pageSize, 49999);
        assert.equal(partitions.cursors.length, 2);
        const ids: string[] = [];
        for (const cursor of partitions.cursors) {
          const page = await fetch(
            base + '/v1/search/sitemap' + (cursor ? '?after=' + cursor : ''),
          );
          assert.equal(page.status, 200);
          const rows = (await page.json()) as { id: string }[];
          assert.ok(rows.length <= 49999);
          ids.push(...rows.map((row) => row.id));
        }
        const eligible = (
          await pool.query('SELECT id FROM public_search_listings ORDER BY id')
        ).rows.map((row) => row.id);
        assert.equal(eligible.length, 50001);
        assert.equal(new Set(ids).size, ids.length);
        assert.deepEqual(ids, eligible);
        assert.equal(
          (await fetch(base + '/v1/search/sitemap?after=invalid')).status,
          400,
        );
        assert.equal(
          (await fetch(base + '/v1/search/sitemap?unexpected=true')).status,
          400,
        );
        await pool.query('UPDATE users SET active=false WHERE id=$1', [seller]);
        assert.deepEqual(
          await (await fetch(base + '/v1/search/sitemap')).json(),
          [],
        );
        assert.deepEqual(
          await (await fetch(base + '/v1/search/sitemap/partitions')).json(),
          { pageSize: 49999, cursors: [null], hasCountryside: false },
        );
      },
    );
  } finally {
    await index.request('/' + index.alias + '-*', 'DELETE');
    await app.close();
    await pool.end();
  }
});
