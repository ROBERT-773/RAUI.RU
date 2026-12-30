import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { freshStaffBearer } from './test-helpers/staff-session';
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
import { hash, token } from './common/security';
import { Search, documentOf } from './modules/search/search';
import { SearchIndex } from './modules/search/index';
import { indexQuery, searchSchema, sortSpec } from './modules/search/contracts';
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
    key?: string,
  ) {
    const response = await fetch(base + '/v1/' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(actor ? { Authorization: 'Bearer ' + secrets.get(actor) } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      data: (await response.json()) as Record<string, unknown>,
    };
  }
  try {
    t.beforeEach(async () => {
      await pool.query("DELETE FROM rate_limits WHERE key='api:127.0.0.1'");
    });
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
            accessible_building_entrance: id === third ? 'true' : true,
            accessible_elevator_90cm: id !== first,
            ...(id === first && {
              additional_metro: 'Водники',
              additional_metro_walk_minutes: 14,
              additional_metro_transit_minutes: 7,
              metro_4: 'Долгопрудная',
              metro_4_walk_minutes: 18,
            }),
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
      'house_offer',
      'new_build_completion_status',
      'new_build_completion_year',
      'new_build_finish',
      'new_build_sale_contract',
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
    const listingIdsOf = (result: { data: Record<string, unknown> }) =>
      (result.data.items as { id: string }[]).map(({ id }) => id).sort();
    const syncSearchIndex = async () => {
      while (await search.sync()) {
        // Replay every pending search projection before checking the index.
      }
      await index.request('/' + index.alias + '/_refresh', 'POST');
    };
    const expectSearchSurfaces = async (
      definition: Record<string, unknown>,
      candidateIds: string[],
      expectedIds: string[],
    ) => {
      const expected = [...expectedIds].sort();
      const list = await call('search', 'POST', definition);
      assert.equal(list.status, 201);
      assert.deepEqual(listingIdsOf(list), expected);

      const map = await call('search/map', 'POST', {
        ...definition,
        bounds: [36, 54, 39, 57],
      });
      assert.equal(map.status, 201);
      assert.deepEqual(
        (map.data.markers as { listingIds: string[] }[])
          .flatMap((marker) => marker.listingIds)
          .sort(),
        expected,
      );

      const selection = await call('search/selection', 'POST', {
        ids: candidateIds,
        definition,
      });
      assert.equal(selection.status, 201);
      assert.deepEqual(listingIdsOf(selection), expected);
    };

    await t.test(
      'approved unlocated listings stay in lists but not on maps',
      async () => {
        const owner = randomUUID(),
          reviewer = randomUUID(),
          address = randomUUID(),
          property = randomUUID(),
          source = randomUUID(),
          listing = randomUUID(),
          caseId = randomUUID();
        const formatted = 'Москва, улица Лесная, дом 23';
        for (const [id, role] of [
          [owner, 'owner'],
          [reviewer, 'admin'],
        ] as const) {
          await pool.query(
            `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at,contact_mode)
             VALUES($1,$2,'fixture-only','Search fixture',$3,now(),now(),'messages')`,
            [id, id + '@example.test', role],
          );
          await acceptFixtureDocuments(pool, id);
        }
        secrets.set(reviewer, await freshStaffBearer(pool, reviewer));
        const ownerToken = token();
        secrets.set(owner, ownerToken);
        await pool.query(
          "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
          [owner, hash(ownerToken), hash(token())],
        );
        await pool.query(
          "INSERT INTO addresses(id,formatted,locality,region_code,point) VALUES($1,$2,'Москва','moscow',NULL)",
          [address, formatted],
        );
        await pool.query(
          "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,$4)",
          [property, owner, address, { area: 55, kitchen_area: 10 }],
        );
        await pool.query(
          "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
          [source],
        );
        await pool.query(
          `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,title,price,status,description)
           VALUES($1,$2,$3,$4,'sale','Квартира на Лесной',16000000,'moderation','Светлая квартира рядом с парком')`,
          [listing, property, source, owner],
        );
        await pool.query(
          `INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants)
           SELECT $1,$2,'photo','search-fixture-' || n || '.jpg','image/jpeg','ready','{"small":{"key":"fixture","mime":"image/jpeg","width":800,"height":600}}'::jsonb FROM generate_series(1,5) AS n`,
          [listing, owner],
        );
        await pool.query(
          'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,1)',
          [caseId, listing],
        );

        const located = [first, second, third].sort();
        const expectList = async (ids: string[]) => {
          await syncSearchIndex();
          const result = await call('search', 'POST', {});
          assert.equal(result.status, 201);
          assert.equal(result.data.total, ids.length);
          assert.deepEqual(listingIdsOf(result), [...ids].sort());
          return result.data.items as Record<string, unknown>[];
        };
        try {
          await expectList(located);
          const approved = await call(
            'admin/moderation/' + caseId + '/decision',
            'POST',
            { decision: 'approve', reason: 'Reviewed for publication' },
            reviewer,
            randomUUID(),
          );
          assert.equal(approved.status, 201);
          const items = await expectList([...located, listing]);
          const card = items.find((item) => item.id === listing);
          assert.ok(card);
          assert.equal(card.address, formatted);
          assert.equal(card.longitude, null);
          assert.equal(card.latitude, null);
          const indexedDocument = async (id: string) => {
            const result = await index.request(
              '/' + index.alias + '/_doc/' + id,
            );
            return result._source as Record<string, unknown>;
          };
          const document = await indexedDocument(listing);
          assert.equal(Object.hasOwn(document, 'location'), false);

          const text = await call('search', 'POST', { q: 'Лесная' });
          assert.equal(text.status, 201);
          assert.deepEqual(listingIdsOf(text), [listing]);
          const expectMap = async (ids: string[]) => {
            // Include both Moscow and (0, 0) to catch a fabricated fallback point.
            const map = await call('search/map', 'POST', {
              bounds: [-1, -1, 39, 57],
            });
            assert.equal(map.status, 201);
            assert.equal(map.data.matched, ids.length);
            assert.deepEqual(
              (map.data.markers as { listingIds: string[] }[])
                .flatMap((marker) => marker.listingIds)
                .sort(),
              [...ids].sort(),
            );
          };
          await expectMap(located);
          await pool.query(
            'UPDATE addresses SET point=ST_SetSRID(ST_MakePoint(37.59,55.78),4326) WHERE id=$1',
            [address],
          );
          await expectList([...located, listing]);
          await expectMap([...located, listing]);
          await pool.query('UPDATE addresses SET point=NULL WHERE id=$1', [
            address,
          ]);
          await expectList([...located, listing]);
          await expectMap(located);

          const removed = await call(
            'listings/' + listing,
            'DELETE',
            { version: 2 },
            owner,
            randomUUID(),
          );
          assert.equal(removed.status, 200);
          assert.equal(removed.data.deleted, true);
          await expectList(located);
          assert.equal((await indexedDocument(listing)).category, '__deleted');

          // A stale document without a point must also be swept by reconciliation.
          const orphan = randomUUID();
          await index.write(orphan, '1', { ...document, id: orphan });
          await index.request('/' + index.alias + '/_refresh', 'POST');
          await search.reconcile();
          await expectList(located);
          assert.equal((await indexedDocument(orphan)).category, '__deleted');
        } finally {
          await pool.query(
            "UPDATE listings SET status='archived' WHERE id=$1 AND status='published'",
            [listing],
          );
          await syncSearchIndex();
        }
      },
    );
    await t.test(
      'accessibility requires declared true features on the same supported apartment',
      async () => {
        const definition = {
          categoryGroup: 'apartments_for_sale',
          dealType: 'sale',
          attributes: {
            accessible_building_entrance: true,
            accessible_elevator_90cm: true,
          },
        };
        await expectSearchSurfaces(
          definition,
          [first, second, third],
          [second],
        );
        const saved = await search.savedSearchMatches(
          searchSchema.parse(definition),
          [first, second, third],
        );
        assert.deepEqual([...saved.matched], [second]);
      },
    );
    await t.test(
      'apartment sale group agrees across list, map, selection and saved searches',
      async () => {
        const definition = {
          dealType: 'sale',
          categoryGroup: 'apartments_for_sale',
          regionCode: 'moscow',
        };
        const listingIds: string[] = [];
        let savedId: string | undefined;
        const regionalSaleCount = async () => {
          const result = await call('search/region-counts', 'GET');
          assert.equal(result.status, 200);
          const regions = result.data.items as {
            code: string;
            apartmentsForSale: number;
          }[];
          return regions.find((region) => region.code === 'moscow')
            ?.apartmentsForSale;
        };
        const collect = (expectedIds: string[]) =>
          expectSearchSurfaces(
            definition,
            [first, second, ...listingIds],
            expectedIds,
          );
        try {
          for (const [category, dealType] of [
            ['new_build', 'sale'],
            ['secondary', 'sale'],
            ['room', 'sale'],
            ['aparthotel', 'sale'],
            ['apartment', 'long_rent'],
          ] as const) {
            const propertyId = randomUUID();
            const listingId = randomUUID();
            await pool.query(
              `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
               SELECT $1,p.created_by,$2,p.address_id,p.attributes
               FROM properties p JOIN listings l ON l.property_id=p.id WHERE l.id=$3`,
              [propertyId, category, first],
            );
            await pool.query(
              `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at)
               SELECT $1,$2,source_id,seller_id,$3,price,title,'published',now()
               FROM listings WHERE id=$4`,
              [listingId, propertyId, dealType, first],
            );
            listingIds.push(listingId);
          }
          await syncSearchIndex();

          const [newBuild, secondary] = listingIds as [
            string,
            string,
            ...string[],
          ];
          await collect([first, newBuild, secondary]);
          assert.equal(await regionalSaleCount(), 3);

          for (const [category, listingId] of [
            ['apartment', first],
            ['new_build', newBuild],
            ['secondary', secondary],
          ] as const) {
            const result = await call('search', 'POST', {
              dealType: 'sale',
              regionCode: 'moscow',
              category,
            });
            assert.equal(result.status, 201);
            assert.deepEqual(listingIdsOf(result), [listingId]);
          }

          const saved = await call(
            'account/saved-searches',
            'POST',
            { name: 'Квартиры на продажу', definition },
            buyer,
          );
          assert.equal(saved.status, 201);
          savedId = saved.data.id as string;
          assert.deepEqual(
            saved.data.definition,
            searchSchema.parse(definition),
          );
          const matching = await search.savedSearchMatches(
            searchSchema.parse(saved.data.definition),
            [first, second, ...listingIds],
          );
          assert.deepEqual(
            matching.matched.sort(),
            [first, newBuild, secondary].sort(),
          );

          // Leave the indexed listing intact to verify the live eligibility pass.
          await pool.query("UPDATE listings SET status='paused' WHERE id=$1", [
            newBuild,
          ]);
          await collect([first, secondary]);
          assert.equal(await regionalSaleCount(), 2);
        } finally {
          if (savedId)
            await call(
              'account/saved-searches/' + savedId,
              'DELETE',
              undefined,
              buyer,
            );
          if (listingIds.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [listingIds],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'long-rent duration and move-in budget match across search surfaces',
      async () => {
        const options = ['year_or_longer', 'several_months', null] as const;
        const listingIds: string[] = [];
        let savedId: string | undefined;
        const scope = {
          dealType: 'long_rent',
          category: 'apartment',
          regionCode: 'moscow',
        };
        const expectResults = (
          definition: Record<string, unknown>,
          expectedIds: string[],
        ) =>
          expectSearchSurfaces(definition, [first, ...listingIds], expectedIds);
        try {
          for (const duration of options) {
            const propertyId = randomUUID();
            const listingId = randomUUID();
            await pool.query(
              `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
               SELECT $1,p.created_by,p.category_code,p.address_id,p.attributes
               FROM properties p JOIN listings l ON l.property_id=p.id WHERE l.id=$2`,
              [propertyId, first],
            );
            await pool.query(
              `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at,terms)
               SELECT $1,$2,source_id,seller_id,'long_rent',45000,'Проверка срока аренды','published',now(),$3
               FROM listings WHERE id=$4`,
              [
                listingId,
                propertyId,
                {
                  prepayment: '1 месяц',
                  ...(duration ? { longRentDuration: duration } : {}),
                  ...(duration === 'year_or_longer' && {
                    deposit: 5000,
                    commissionFixed: 10000,
                    commissionPayer: 'owner',
                  }),
                  ...(duration === 'several_months' && {
                    deposit: 0,
                    commission: 50,
                    commissionPayer: 'tenant',
                  }),
                },
                first,
              ],
            );
            listingIds.push(listingId);
          }
          await syncSearchIndex();
          await expectResults(scope, listingIds);
          const [year, months] = listingIds as [string, string, string];
          const preferYear = { ...scope, longRentDuration: 'year_or_longer' };
          const preferMonths = { ...scope, longRentDuration: 'several_months' };
          await expectResults(preferYear, [year]);
          await expectResults(preferMonths, [months]);
          const budget = {
            ...scope,
            sellerType: 'owner',
            moveInMax: 50000,
            noCommission: true,
          };
          await expectResults(budget, [year]);
          await expectResults({ ...scope, moveInMax: 49999 }, []);
          await expectResults({ ...scope, moveInMax: 67500 }, [year, months]);
          await expectResults({ ...scope, noCommission: true }, [year]);
          await pool.query(
            'UPDATE listings SET availability_confirmed_at=now() WHERE id=$1',
            [year],
          );
          await syncSearchIndex();
          // Rebuilding existing documents must produce the same costs as incremental sync.
          await search.reindex();
          await syncSearchIndex();
          const indexed = await index.request(
            '/' + index.alias + '/_doc/' + year,
          );
          const source = indexed._source as Record<string, unknown>;
          assert.equal(source.move_in_amount, 50000);
          assert.equal(source.no_commission, true);
          assert.equal(source.seller_type, 'owner');
          assert.equal('rental_payment' in source, false);
          await expectResults(budget, [year]);
          const page = await call('search', 'POST', budget);
          assert.equal(page.data.total, 1);
          const card = (page.data.items as Record<string, unknown>[])[0]!;
          assert.equal(card.moveInAmount, 50000);
          assert.equal(card.noCommission, true);
          assert.equal(card.seller_type, 'owner');
          assert.equal(
            source.availability_confirmed_at,
            card.availabilityConfirmedAt,
          );
          assert.match(
            String(card.availabilityConfirmedAt),
            /^\d{4}-\d{2}-\d{2}T/,
          );
          assert.equal('rental_payment' in card, false);
          assert.equal('terms' in card, false);
          const detail = await call('listings/' + year + '/public', 'GET');
          assert.equal(detail.status, 200);
          assert.equal(
            (detail.data.rentalTerms as { longRentDuration: string })
              .longRentDuration,
            'year_or_longer',
          );

          const saved = await call(
            'account/saved-searches',
            'POST',
            {
              name: 'Аренда от года',
              definition: { ...preferYear, ...budget },
            },
            buyer,
          );
          assert.equal(saved.status, 201);
          savedId = saved.data.id as string;
          assert.equal(
            searchSchema.parse(saved.data.definition).longRentDuration,
            'year_or_longer',
          );
          const restored = searchSchema.parse(saved.data.definition);
          assert.equal(restored.moveInMax, 50000);
          assert.equal(restored.noCommission, true);
          assert.equal(restored.sellerType, 'owner');
          assert.deepEqual(
            await search.savedSearchMatches(restored, listingIds),
            { matched: [year], waiting: [] },
          );
          assert.equal(
            (await call('search', 'POST', { ...preferYear, dealType: 'sale' }))
              .status,
            400,
          );

          // Verify that an outdated search index cannot retain the previous term.
          await pool.query(
            'UPDATE listings SET terms=terms || \'{"longRentDuration":"several_months","commissionPayer":"tenant"}\'::jsonb WHERE id=$1',
            [year],
          );
          await expectResults(preferYear, []);
          await expectResults(budget, []);
          assert.deepEqual(
            await search.savedSearchMatches(
              searchSchema.parse(budget),
              listingIds,
            ),
            { matched: [], waiting: [] },
          );
          await syncSearchIndex();
          await expectResults(preferMonths, [year, months]);
          await expectResults({ ...scope, moveInMax: 60000 }, [year]);
          const revised = await call('search', 'POST', {
            ...scope,
            moveInMax: 60000,
          });
          assert.equal(
            'availabilityConfirmedAt' in (revised.data.items as object[])[0]!,
            false,
          );
          // Half a kopeck rounds up. No match one kopeck over the budget.
          await pool.query(
            `UPDATE listings SET price=32768.70,
             terms=(terms - 'commissionFixed') || '{"deposit":0,"prepayment":"1 месяц","commissionPayer":"tenant","commission":15}'::jsonb
             WHERE id=$1`,
            [year],
          );
          await syncSearchIndex();
          await expectResults({ ...scope, moveInMax: 37684 }, []);
          await expectResults({ ...scope, moveInMax: 37685 }, [year]);
        } finally {
          if (savedId)
            await call(
              'account/saved-searches/' + savedId,
              'DELETE',
              undefined,
              buyer,
            );
          if (listingIds.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [listingIds],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'room attributes remain distinct across publication, public detail and search',
      async () => {
        const rooms: {
          deal: 'long_rent' | 'sale';
          attributes: Record<string, number>;
        }[] = [
          {
            deal: 'long_rent',
            attributes: {
              area: 54,
              rooms: 5,
              rooms_in_apartment: 2,
              rooms_for_rent: 1,
              room_area: 12,
            },
          },
          {
            deal: 'long_rent',
            attributes: {
              area: 54,
              rooms_in_apartment: 3,
              rooms_for_rent: 2,
              room_area: 12,
            },
          },
          {
            deal: 'long_rent',
            attributes: {
              area: 70,
              rooms_in_apartment: 4,
              rooms_for_rent: 1,
              room_area: 18,
            },
          },
          { deal: 'long_rent', attributes: { area: 12, rooms: 2 } },
          {
            deal: 'sale',
            attributes: { area: 52, rooms_in_apartment: 2, room_area: 12 },
          },
        ];
        const scope = {
          dealType: 'long_rent',
          category: 'room',
          regionCode: 'moscow',
        };
        const ids: string[] = [];
        const properties: string[] = [];
        let savedId: string | undefined;
        const collect = (
          definition: Record<string, unknown>,
          expectedIds: string[],
        ) => expectSearchSurfaces(definition, [first, ...ids], expectedIds);
        try {
          for (const { deal, attributes } of rooms) {
            const propertyId = randomUUID();
            const listingId = randomUUID();
            await pool.query(
              `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
               SELECT $1,p.created_by,'room',p.address_id,$2
               FROM properties p JOIN listings l ON l.property_id=p.id WHERE l.id=$3`,
              [propertyId, attributes, first],
            );
            await pool.query(
              `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at)
               SELECT $1,$2,source_id,seller_id,$3,45000,'Проверка параметров комнаты','published',now()
               FROM listings WHERE id=$4`,
              [listingId, propertyId, deal, first],
            );
            properties.push(propertyId);
            ids.push(listingId);
          }
          const [two, three, four, legacy, forSale] = ids as [
            string,
            string,
            string,
            string,
            string,
          ];
          await syncSearchIndex();
          await collect(scope, [two, three, four, legacy]);
          const nonAdjacent = {
            ...scope,
            attributes: { rooms_in_apartment: { in: [2, 4] } },
          };
          await collect(nonAdjacent, [two, four]);
          await collect(
            {
              ...scope,
              attributes: {
                rooms_in_apartment: { min: 2, max: 3 },
                rooms_for_rent: { min: 2, max: 2 },
                room_area: { min: 11, max: 13 },
                area: { min: 50, max: 60 },
              },
            },
            [three],
          );
          await collect(
            { ...scope, attributes: { rooms: { min: 2, max: 2 } } },
            [legacy],
          );
          await collect(
            {
              ...scope,
              dealType: 'sale',
              attributes: {
                rooms_in_apartment: { in: [2] },
                room_area: { min: 10 },
              },
            },
            [forSale],
          );
          for (const incompatible of [
            {
              ...scope,
              category: 'apartment',
              attributes: { room_area: { min: 10 } },
            },
            {
              ...scope,
              dealType: 'sale',
              attributes: { rooms_for_rent: { min: 1 } },
            },
          ]) {
            assert.equal(
              (await call('search', 'POST', incompatible)).status,
              400,
            );
          }

          const attributesOf = async (id: string) => {
            const response = await call('listings/' + id + '/public', 'GET');
            assert.equal(response.status, 200);
            return (
              response.data.property as { attributes: Record<string, unknown> }
            ).attributes;
          };
          const detail = await attributesOf(two);
          assert.equal(detail.area, 54);
          assert.equal(detail.room_area, 12);
          assert.equal(detail.rooms_in_apartment, 2);
          assert.equal(detail.rooms_for_rent, 1);
          const legacyAttributes = await attributesOf(legacy);
          assert.equal(legacyAttributes.rooms, 2);
          assert.equal(legacyAttributes.rooms_in_apartment, undefined);
          assert.equal(legacyAttributes.room_area, undefined);

          const saved = await call(
            'account/saved-searches',
            'POST',
            {
              name: 'Комнаты в двух- и четырёхкомнатных квартирах',
              definition: nonAdjacent,
            },
            buyer,
          );
          assert.equal(saved.status, 201);
          savedId = saved.data.id as string;
          const savedDefinition = searchSchema.parse(saved.data.definition);
          assert.deepEqual(savedDefinition.attributes.rooms_in_apartment, {
            in: [2, 4],
          });
          const matches = await search.savedSearchMatches(savedDefinition, ids);
          assert.deepEqual([...matches.matched].sort(), [two, four].sort());
          assert.deepEqual(matches.waiting, []);

          await pool.query(
            'UPDATE properties SET attributes=attributes || \'{"rooms_in_apartment":3}\'::jsonb WHERE id=$1',
            [properties[0]],
          );
          await collect(nonAdjacent, [four]);
          await syncSearchIndex();
          await collect(
            { ...scope, attributes: { rooms_in_apartment: { in: [3] } } },
            [two, three],
          );
        } finally {
          if (savedId)
            await call(
              'account/saved-searches/' + savedId,
              'DELETE',
              undefined,
              buyer,
            );
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'new-build completion and finish agree across indexed and live search surfaces',
      async () => {
        const scope = {
          dealType: 'sale',
          categoryGroup: 'apartments_for_sale',
          regionCode: 'moscow',
        };
        const {
          rows: [origin],
        } = await pool.query<{ address_id: string }>(
          'SELECT p.address_id FROM properties p JOIN listings l ON l.property_id=p.id WHERE l.id=$1',
          [first],
        );
        assert.ok(origin);
        const developer = randomUUID();
        const building = randomUUID();
        const olderBuilding = randomUUID();
        const ids: string[] = [];
        let savedId: string | undefined;
        const collect = (
          definition: Record<string, unknown>,
          expected: string[],
        ) =>
          expectSearchSurfaces(
            { ...scope, ...definition },
            [first, ...ids],
            expected,
          );
        async function addListing(
          facts: Record<string, unknown>,
          buildingId?: string,
        ) {
          const property = randomUUID();
          const listing = randomUUID();
          await pool.query(
            `INSERT INTO properties(id,created_by,category_code,address_id,building_id,attributes)
             VALUES($1,$2,'new_build',$3,$4,$5::jsonb)`,
            [
              property,
              seller,
              origin!.address_id,
              buildingId ?? null,
              JSON.stringify({ area: 48, ...facts }),
            ],
          );
          await pool.query(
            `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at)
             SELECT $1,$2,source_id,seller_id,'sale',5100000,'Проверка сдачи корпуса','published',now()
             FROM listings WHERE id=$3`,
            [listing, property, first],
          );
          ids.push(listing);
          return listing;
        }
        async function publicDetail(id: string) {
          const response = await call('listings/' + id + '/public', 'GET');
          assert.equal(response.status, 200);
          return response.data;
        }
        try {
          await pool.query(
            "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Тестовый застройщик','developer',$2)",
            [developer, seller],
          );
          await pool.query(
            `INSERT INTO buildings(id,organization_id,address_id,name,completion_date,completion_status)
             VALUES($1,$3,$4,'А','2027-04-15','under_construction'),($2,$3,$4,'Б','2020-07-01',NULL)`,
            [building, olderBuilding, developer, origin.address_id],
          );
          const linked = await addListing(
            {
              new_build_completion_year: 2029,
              new_build_completion_quarter: 3,
              new_build_finish: 'fine',
              new_build_sale_contract: 'housing_cooperative',
            },
            building,
          );
          const completed = await addListing({
            new_build_completion_status: 'completed',
            new_build_completion_year: 2027,
            new_build_finish: 'pre_fine',
            new_build_sale_contract: 'participation',
          });
          const furnished = await addListing({
            new_build_completion_year: 2027,
            new_build_finish: 'fine_with_furniture',
            new_build_sale_contract: 'assignment',
          });
          const legacy = await addListing({
            building_year: 2027,
            renovation: 'cosmetic',
          });
          const earlierPlan = await addListing(
            { new_build_finish: 'fine' },
            olderBuilding,
          );
          const laterPlan = await addListing({
            new_build_completion_year: 2031,
            new_build_finish: 'fine',
          });
          await syncSearchIndex();

          const combined = {
            newBuildCompletion: { completed: true, years: [2027] },
            newBuildFinishes: ['fine_with_furniture', 'pre_fine'],
            newBuildSaleContracts: ['participation', 'assignment'],
          };
          await collect(combined, [completed, furnished]);
          await collect(
            { newBuildSaleContracts: ['assignment', 'housing_cooperative'] },
            [furnished, linked],
          );
          await collect({ newBuildCompletion: { completed: true } }, [
            completed,
          ]);
          await collect({ newBuildCompletion: { years: [2027] } }, [
            linked,
            furnished,
          ]);
          await collect({ newBuildCompletion: { years: [2020] } }, [
            earlierPlan,
          ]);
          await collect({ newBuildCompletion: { fromYear: 2030 } }, [
            laterPlan,
          ]);
          await collect(
            {
              category: 'new_build',
              categoryGroup: undefined,
              newBuildFinishes: ['fine'],
            },
            [linked, earlierPlan, laterPlan],
          );

          for (const invalid of [
            {
              ...scope,
              dealType: 'long_rent',
              newBuildCompletion: { completed: true },
            },
            { ...scope, category: 'room', newBuildFinishes: ['fine'] },
            { ...scope, newBuildCompletion: {} },
            { ...scope, newBuildSaleContracts: ['direct'] },
            {
              ...scope,
              categoryGroup: undefined,
              category: 'secondary',
              newBuildSaleContracts: ['assignment'],
            },
          ]) {
            assert.equal((await call('search', 'POST', invalid)).status, 400);
          }
          const detail = await publicDetail(linked);
          assert.deepEqual(detail.newBuild, {
            completionStatus: 'under_construction',
            completionYear: 2027,
            completionQuarter: 2,
            finish: 'fine',
            saleContract: 'housing_cooperative',
          });
          const attributes = (
            detail.property as { attributes: Record<string, unknown> }
          ).attributes;
          assert.equal(attributes.new_build_completion_year, undefined);
          assert.equal(attributes.new_build_sale_contract, undefined);
          assert.equal((await publicDetail(legacy)).newBuild, undefined);
          assert.deepEqual((await publicDetail(earlierPlan)).newBuild, {
            completionYear: 2020,
            completionQuarter: 3,
            finish: 'fine',
          });

          const saved = await call(
            'account/saved-searches',
            'POST',
            {
              name: 'Сданные и строящиеся новостройки с отделкой',
              definition: { ...scope, ...combined },
            },
            buyer,
          );
          assert.equal(saved.status, 201);
          savedId = saved.data.id as string;
          const definition = searchSchema.parse(saved.data.definition);
          assert.deepEqual(
            definition.newBuildCompletion,
            combined.newBuildCompletion,
          );
          assert.deepEqual(
            [...(definition.newBuildFinishes ?? [])].sort(),
            [...combined.newBuildFinishes].sort(),
          );
          assert.deepEqual(
            [...(definition.newBuildSaleContracts ?? [])].sort(),
            [...combined.newBuildSaleContracts].sort(),
          );
          const matches = await search.savedSearchMatches(definition, ids);
          assert.deepEqual(
            [...matches.matched].sort(),
            [completed, furnished].sort(),
          );
          assert.deepEqual(matches.waiting, []);
          await pool.query(
            `UPDATE properties SET attributes=attributes || '{"new_build_sale_contract":"preliminary"}'::jsonb
            WHERE id=(SELECT property_id FROM listings WHERE id=$1)`,
            [furnished],
          );
          await collect(combined, [completed]);
          await syncSearchIndex();
          await collect({ newBuildSaleContracts: ['preliminary'] }, [
            furnished,
          ]);

          await pool.query(
            "UPDATE buildings SET completion_status='completed' WHERE id=$1",
            [building],
          );
          await collect({ newBuildCompletion: { years: [2027] } }, [furnished]);
          await syncSearchIndex();
          await collect({ newBuildCompletion: { completed: true } }, [
            linked,
            completed,
          ]);

          await pool.query(
            "UPDATE buildings SET completion_date='2300-01-01' WHERE id=$1",
            [olderBuilding],
          );
          await syncSearchIndex();
          await collect({ newBuildCompletion: { fromYear: 2020 } }, [
            furnished,
            laterPlan,
          ]);
          assert.deepEqual((await publicDetail(earlierPlan)).newBuild, {
            finish: 'fine',
          });
        } finally {
          if (savedId)
            await call(
              'account/saved-searches/' + savedId,
              'DELETE',
              undefined,
              buyer,
            );
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'countryside areas and declared amenities match across list, map and selection',
      async () => {
        const scope = { dealType: 'sale', regionCode: 'moscow' };
        const ids: string[] = [];
        const address = randomUUID();
        await pool.query(
          `INSERT INTO addresses(id,region_code,district,locality,formatted,point)
           VALUES($1,'moscow','Внуково','Москва','Москва, Внуково, Заводское шоссе, 23',
                  ST_SetSRID(ST_MakePoint(37.32,55.62),4326))`,
          [address],
        );
        async function addListing(
          category: string,
          attributes: Record<string, unknown>,
          deal = 'sale',
          terms: Record<string, string> = {},
        ) {
          const property = randomUUID();
          const listing = randomUUID();
          await pool.query(
            `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
             VALUES($1,$2,$3,$4,$5::jsonb)`,
            [property, seller, category, address, JSON.stringify(attributes)],
          );
          await pool.query(
            `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at,terms)
             SELECT $1,$2,source_id,seller_id,$4,$5,'Условия загородного объекта','published',now(),$6::jsonb
             FROM listings WHERE id=$3`,
            [
              listing,
              property,
              first,
              deal,
              deal === 'sale' ? 5100000 : 51000,
              JSON.stringify(terms),
            ],
          );
          ids.push(listing);
          return { property, listing };
        }
        const collect = (
          category: string,
          attributes: Record<string, unknown>,
          expected: string[],
        ) =>
          expectSearchSurfaces(
            { ...scope, category, attributes },
            [first, ...ids],
            expected,
          );
        try {
          await addListing('land', { area: 628 });
          const atBoundary = await addListing('land', {
            area: 629,
            land_status: 'ДНП',
            country_gas_source: 'connection_possible',
          });
          const aboveBoundary = await addListing('land', {
            area: 630,
            land_status: 'Земля промназначения',
            country_gas_source: 'gasholder',
          });
          const permanent = await addListing('house', {
            area: 114,
            land_area: 800,
            country_house_use: 'permanent',
            bathhouse: true,
            swimming_pool: false,
            terrace: true,
            country_house_material: 'brick',
            country_heating_type: 'central_gas',
            country_bedroom_count: 3,
            country_indoor_bathroom: false,
            garage_on_site: false,
            country_gas_source: 'connected',
            gas_supply: false,
          });
          const seasonal = await addListing('house', {
            area: 114,
            land_area: 620,
            country_house_use: 'seasonal',
            bathhouse: false,
            swimming_pool: true,
            country_house_material: 'wood',
            country_heating_type: 'none',
            country_bedroom_count: 5,
            country_indoor_bathroom: true,
            garage_on_site: true,
            country_gas_source: 'none',
            gas_supply: true,
          });
          const legacyGas = await addListing('house', {
            area: 114,
            land_area: 950,
            gas_supply: true,
          });
          await addListing('house', { area: 97, gas_supply: 'true' });
          const town = await addListing('townhouse', {
            area: 115,
            land_area: 810,
            country_house_use: 'permanent',
            bathhouse: true,
            swimming_pool: false,
            terrace: true,
          });
          const part = await addListing('house', { area: 60 }, 'long_rent', {
            houseOffer: 'part',
          });
          const whole = await addListing('house', { area: 90 }, 'long_rent', {
            houseOffer: 'whole',
          });
          await addListing('house', { area: 85 }, 'long_rent');
          await syncSearchIndex();
          await collect('land', { area: { min: 629 } }, [
            atBoundary.listing,
            aboveBoundary.listing,
          ]);
          await collect(
            'house',
            { area: { max: 115 }, land_area: { min: 790 }, terrace: true },
            [permanent.listing],
          );
          await collect('house', { bathhouse: false }, [seasonal.listing]);
          await collect('house', { swimming_pool: false }, [permanent.listing]);
          await collect(
            'house',
            {
              country_house_material: 'brick',
              country_heating_type: 'central_gas',
              country_bedroom_count: { min: 3, max: 3 },
              country_indoor_bathroom: false,
              garage_on_site: false,
            },
            [permanent.listing],
          );
          await collect('house', { country_bedroom_count: { min: 4 } }, [
            seasonal.listing,
          ]);
          await collect('house', { garage_on_site: false }, [
            permanent.listing,
          ]);
          await collect('house', { country_indoor_bathroom: false }, [
            permanent.listing,
          ]);
          await collect(
            'land',
            { land_status: 'ДНП', country_gas_source: 'connection_possible' },
            [atBoundary.listing],
          );
          await collect(
            'land',
            {
              land_status: 'Земля промназначения',
              country_gas_source: 'gasholder',
            },
            [aboveBoundary.listing],
          );
          const availableGas = {
            ...scope,
            category: 'house',
            countryGasAvailable: true,
          };
          await expectSearchSurfaces(availableGas, ids, [
            legacyGas.listing,
            permanent.listing,
          ]);
          await expectSearchSurfaces(
            { ...availableGas, category: 'land' },
            ids,
            [atBoundary.listing, aboveBoundary.listing],
          );
          assert.equal(
            (
              await call('search', 'POST', {
                ...availableGas,
                category: 'room',
              })
            ).status,
            400,
          );
          await pool.query(
            `UPDATE properties SET attributes=attributes || '{"country_gas_source":"none"}'::jsonb WHERE id=$1`,
            [legacyGas.property],
          );
          await expectSearchSurfaces(availableGas, ids, [permanent.listing]);
          const definitions = await call('categories/land/attributes', 'GET');
          assert.equal(definitions.status, 200);
          const definitionsByCode = new Map(
            (
              definitions.data as unknown as {
                code: string;
                options: string[];
              }[]
            ).map(({ code, options }) => [code, options]),
          );
          assert.ok(!definitionsByCode.has('country_bedroom_count'));
          assert.deepEqual(definitionsByCode.get('country_gas_source'), [
            'connected',
            'connection_possible',
            'gasholder',
            'none',
          ]);
          assert.deepEqual(definitionsByCode.get('land_status'), [
            'ИЖС',
            'ЛПХ',
            'Садоводство',
            'Другое',
            'Фермерское хозяйство',
            'ДНП',
            'Земля промназначения',
          ]);
          await pool.query(
            'UPDATE properties SET attributes=attributes || \'{"country_bedroom_count":"3"}\'::jsonb WHERE id=$1',
            [permanent.property],
          );
          await collect(
            'house',
            { country_bedroom_count: { min: 3, max: 3 } },
            [],
          );
          await collect(
            'townhouse',
            { country_house_use: 'permanent', terrace: true },
            [town.listing],
          );
          assert.equal(
            (
              await call('search', 'POST', {
                ...scope,
                category: 'land',
                attributes: { terrace: true },
              })
            ).status,
            400,
          );
          const partialRental = {
            ...scope,
            dealType: 'long_rent',
            category: 'house',
            houseOffer: 'part',
          };
          await expectSearchSurfaces(partialRental, ids, [part.listing]);
          const wholeRental = { ...partialRental, houseOffer: 'whole' };
          await expectSearchSurfaces(wholeRental, ids, [whole.listing]);
          assert.equal(
            (
              await call('search', 'POST', {
                ...partialRental,
                dealType: 'short_rent',
              })
            ).status,
            400,
          );
          const detail = await call(
            'listings/' + part.listing + '/public',
            'GET',
          );
          assert.equal(detail.status, 200);
          assert.equal(detail.data.houseOffer, 'part');
          const list = await call('search', 'POST', partialRental);
          assert.equal(
            (list.data.items as { houseOffer: string }[])[0]?.houseOffer,
            'part',
          );
          await pool.query(
            'UPDATE listings SET terms=terms || \'{"houseOffer":"whole"}\'::jsonb WHERE id=$1',
            [part.listing],
          );
          await expectSearchSurfaces(partialRental, ids, []);
          await syncSearchIndex();
          await expectSearchSurfaces(wholeRental, ids, [
            part.listing,
            whole.listing,
          ]);

          const savedDefinition = searchSchema.parse({
            ...scope,
            category: 'house',
            attributes: { country_house_use: 'permanent', bathhouse: true },
          });
          const matches = await search.savedSearchMatches(savedDefinition, ids);
          assert.deepEqual([...matches.matched], [permanent.listing]);
          assert.deepEqual(matches.waiting, []);
          await pool.query(
            "UPDATE properties SET attributes=attributes-'bathhouse' WHERE id=$1",
            [permanent.property],
          );
          await collect('house', { bathhouse: true }, []);
          await syncSearchIndex();
          await collect('house', { bathhouse: false }, [seasonal.listing]);
        } finally {
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'parking facets keep selected types independent and commercial rent uses an annual rate',
      async () => {
        const ids: string[] = [];
        const address = randomUUID();
        await pool.query(
          `INSERT INTO addresses(id,region_code,district,locality,formatted,point)
           VALUES($1,'moscow','Люблино','Москва','Москва, Люблино, Совхозная улица, 4',
                  ST_SetSRID(ST_MakePoint(37.76,55.67),4326))`,
          [address],
        );
        async function addListing(
          category: string,
          deal: string,
          price: number,
          attributes: Record<string, unknown>,
        ) {
          const property = randomUUID();
          const listing = randomUUID();
          await pool.query(
            'INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,$3,$4,$5::jsonb)',
            [property, seller, category, address, JSON.stringify(attributes)],
          );
          await pool.query(
            `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at)
             SELECT $1,$2,source_id,seller_id,$4,$5,'Коммерческий объект','published',now()
             FROM listings WHERE id=$3`,
            [listing, property, first, deal, price],
          );
          ids.push(listing);
          return { listing, property };
        }
        try {
          const garage = await addListing('parking', 'sale', 1200000, {
            area: 19,
            parking_unit_type: 'garage',
            parking_facility_type: 'ground',
            parking_status: 'owned',
            fire_suppression: false,
          });
          const space = await addListing('parking', 'sale', 1300000, {
            area: 13,
            parking_unit_type: 'parking_space',
            parking_facility_type: 'underground',
            parking_status: 'owned',
            fire_suppression: false,
          });
          const multilevel = await addListing('parking', 'sale', 1350000, {
            area: 13,
            parking_unit_type: 'parking_space',
            parking_facility_type: 'multilevel',
            parking_status: 'owned',
          });
          const box = await addListing('parking', 'sale', 900000, {
            area: 22,
            parking_unit_type: 'box',
            parking_facility_type: 'ground',
            parking_status: 'cooperative',
          });
          const legacy = await addListing('parking', 'sale', 810000, {
            area: 18,
            parking: 'Подземная',
          });
          const monthlyGarage = await addListing(
            'parking',
            'long_rent',
            17000,
            {
              area: 23,
              parking_unit_type: 'garage',
              parking_facility_type: 'ground',
              electricity: true,
            },
          );
          const office = await addListing('commercial', 'long_rent', 150000, {
            area: 100,
            automatic_gates: true,
            commercial_property_type: 'Офис',
            commercial_building_class: 'A',
            commercial_has_cafe: true,
            commercial_has_park: false,
          });
          const below = await addListing('commercial', 'long_rent', 149900, {
            area: 100,
            commercial_property_type: 'Офис',
            commercial_building_class: 'A',
            commercial_has_cafe: false,
            commercial_has_park: true,
          });
          const desk = await addListing('commercial', 'long_rent', 150000, {
            area: 100,
            commercial_property_type: 'Коворкинг',
            commercial_has_cafe: 'true',
          });
          await syncSearchIndex();

          const parking = {
            category: 'parking',
            dealType: 'sale',
            regionCode: 'moscow',
          };
          const combined = {
            ...parking,
            attributes: {
              parking_unit_type: { in: ['garage', 'parking_space'] },
              parking_facility_type: { in: ['ground', 'underground'] },
              parking_status: { in: ['owned'] },
              fire_suppression: false,
            },
          };
          await expectSearchSurfaces(parking, ids, [
            garage.listing,
            space.listing,
            multilevel.listing,
            box.listing,
            legacy.listing,
          ]);
          await expectSearchSurfaces(combined, ids, [
            garage.listing,
            space.listing,
          ]);
          await expectSearchSurfaces(
            {
              ...parking,
              dealType: 'long_rent',
              attributes: { parking_unit_type: 'garage', electricity: true },
            },
            ids,
            [monthlyGarage.listing],
          );
          const saved = await search.savedSearchMatches(
            searchSchema.parse(combined),
            ids,
          );
          assert.deepEqual(
            [...saved.matched].sort(),
            [garage.listing, space.listing].sort(),
          );
          assert.deepEqual(saved.waiting, []);
          const detail = await call(
            'listings/' + legacy.listing + '/public',
            'GET',
          );
          assert.equal(detail.status, 200);
          const attrs = (
            detail.data.property as { attributes: Record<string, unknown> }
          ).attributes;
          assert.equal(attrs.parking, 'Подземная');
          assert.equal(attrs.parking_facility_type, undefined);
          await pool.query(
            `UPDATE properties SET attributes=attributes || '{"parking_facility_type":"multilevel"}'::jsonb WHERE id=$1`,
            [space.property],
          );
          await expectSearchSurfaces(combined, ids, [garage.listing]);

          const commercial = {
            category: 'commercial',
            dealType: 'long_rent',
            regionCode: 'moscow',
          };
          // A document indexed before this field was searchable has no nested gate entry.
          const indexedPath = '/' + index.alias + '/_doc/' + office.listing;
          const oldDocument = (await index.request(indexedPath))._source as {
            attributes: { code: string }[];
          };
          assert.ok(
            oldDocument.attributes.some(
              (item) => item.code === 'automatic_gates',
            ),
          );
          oldDocument.attributes = oldDocument.attributes.filter(
            (item) => item.code !== 'automatic_gates',
          );
          await index.request(
            indexedPath + '?refresh=true',
            'PUT',
            oldDocument,
          );
          const gates = {
            ...commercial,
            attributes: { automatic_gates: true },
          };
          assert.deepEqual(
            listingIdsOf(await call('search', 'POST', gates)),
            [],
          );
          // The release job rebuilds from Postgres, flips the alias and drains changes.
          await search.reindex();
          await syncSearchIndex();
          await expectSearchSurfaces(
            { ...commercial, attributes: { automatic_gates: true } },
            ids,
            [office.listing],
          );
          await expectSearchSurfaces(
            { ...commercial, attributes: { automatic_gates: false } },
            ids,
            [],
          );
          const annual = {
            ...commercial,
            commercialRentPricePerM2Year: { min: 18000 },
          };
          const infrastructure = {
            ...commercial,
            commercialInfrastructure: [
              'commercial_has_park',
              'commercial_has_cafe',
            ],
          };
          await expectSearchSurfaces(infrastructure, ids, [
            office.listing,
            below.listing,
          ]);
          await expectSearchSurfaces(
            {
              ...annual,
              commercialInfrastructure: infrastructure.commercialInfrastructure,
            },
            ids,
            [office.listing],
          );
          const savedInfrastructure = await search.savedSearchMatches(
            searchSchema.parse(infrastructure),
            ids,
          );
          assert.deepEqual(
            [...savedInfrastructure.matched].sort(),
            [office.listing, below.listing].sort(),
          );
          assert.equal(
            (
              await call('search', 'POST', {
                ...infrastructure,
                category: 'parking',
              })
            ).status,
            400,
          );
          await expectSearchSurfaces(annual, ids, [office.listing]);
          await expectSearchSurfaces(
            { ...commercial, price: { min: 149900, max: 150000 } },
            ids,
            [below.listing, office.listing, desk.listing],
          );
          await expectSearchSurfaces(
            { ...commercial, pricePerM2: { min: 1500 } },
            ids,
            [office.listing, desk.listing],
          );
          assert.equal(
            (await call('search', 'POST', { ...annual, dealType: 'sale' }))
              .status,
            400,
          );
          assert.equal(
            (
              await call('search', 'POST', {
                ...annual,
                commercialRentPricePerM2Year: {},
              })
            ).status,
            400,
          );
          const annualMatches = await search.savedSearchMatches(
            searchSchema.parse(annual),
            ids,
          );
          assert.deepEqual([...annualMatches.matched], [office.listing]);
          assert.deepEqual(annualMatches.waiting, []);
        } finally {
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    async function addGeographicListing(
      ids: string[],
      region: string,
      locality: string,
      district: string,
      longitude: number,
    ) {
      const address = randomUUID();
      const property = randomUUID();
      const listing = randomUUID();
      await pool.query(
        `INSERT INTO addresses(id,region_code,district,locality,formatted,point)
             VALUES($1,$2,$3,$4,$4 || ', ' || $3 || ', Садовая улица, 4',ST_SetSRID(ST_MakePoint($5,55.55),4326))`,
        [address, region, district, locality, longitude],
      );
      await pool.query(
        `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
             VALUES($1,$2,'secondary',$3,'{"area":50}')`,
        [property, seller, address],
      );
      await pool.query(
        `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at)
             SELECT $1,$2,source_id,seller_id,'sale',5100000,'Проверка района','published',now() FROM listings WHERE id=$3`,
        [listing, property, first],
      );
      ids.push(listing);
      return { listing, address };
    }
    await t.test(
      'scoped locality accepts the settlement name with or without its type',
      async () => {
        const ids: string[] = [];
        const regionCode = 'khanty_mansi';
        const full = 'пгт Белый Яр';
        try {
          // Use the same synthetic map window for all three candidates. The
          // region and locality filters alone must separate these records.
          const target = await addGeographicListing(
            ids,
            regionCode,
            full,
            'Северный',
            37.51,
          );
          const other = await addGeographicListing(
            ids,
            'khakassia',
            'Белый Яр',
            'Северный',
            37.52,
          );
          await addGeographicListing(
            ids,
            regionCode,
            'пгт Белый Яр Верхний',
            'Южный',
            37.53,
          );
          await syncSearchIndex();
          for (const locality of ['Белый Яр', full]) {
            const definition = { regionCode, locality };
            await expectSearchSurfaces(definition, ids, [target.listing]);
            const saved = await search.savedSearchMatches(
              searchSchema.parse(definition),
              ids,
            );
            assert.deepEqual([...saved.matched], [target.listing]);
            assert.deepEqual(saved.waiting, []);
          }
          await expectSearchSurfaces(
            { regionCode: 'khakassia', locality: 'Белый Яр' },
            ids,
            [other.listing],
          );
          const choices = async (region: string, q: string) => {
            const response = await call(
              'search/locations?' +
                new URLSearchParams({ kind: 'city', regionCode: region, q }),
              'GET',
            );
            assert.equal(response.status, 200);
            return response.data.items;
          };
          for (const q of ['белый яр', full]) {
            assert.deepEqual(await choices(regionCode, q), [
              full,
              'пгт Белый Яр Верхний',
            ]);
          }
          assert.deepEqual(await choices('khakassia', 'Белый Яр'), [
            'Белый Яр',
          ]);
          // Text search can also match a street or a longer name. Remove the
          // prefix neighbour before checking the single matching local offer.
          await pool.query(
            "UPDATE listings SET status='archived' WHERE id=$1",
            [ids[2]],
          );
          await syncSearchIndex();
          await expectSearchSurfaces({ regionCode, q: 'Белый Яр' }, ids, [
            target.listing,
          ]);
        } finally {
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
        }
      },
    );
    await t.test(
      'grouped geography keeps districts paired to their locality and region',
      async () => {
        const ids: string[] = [];
        let savedId: string | undefined;
        const addListing = addGeographicListing.bind(null, ids);
        try {
          const moscow = await addListing(
            'moscow',
            'Москва',
            'Центральный',
            37.63,
          );
          const troitsk = await addListing(
            'moscow',
            'Троицк',
            'Центральный',
            37.29,
          );
          const khimki = await addListing(
            'moscow_oblast',
            'Химки',
            'Левобережный',
            37.46,
          );
          await addListing('moscow_oblast', 'Химки', 'Центральный', 37.45);
          await addListing('kaluga_oblast', 'Калуга', 'Левобережный', 36.26);
          await syncSearchIndex();
          const scope = { dealType: 'sale', category: 'secondary' };
          const geoAreas = [
            {
              regionCode: 'moscow',
              districts: [{ locality: 'Москва', district: 'Центральный' }],
            },
            {
              regionCode: 'moscow_oblast',
              districts: [{ locality: 'Химки', district: 'Левобережный' }],
            },
          ];
          const definition = { ...scope, geoAreas };
          await expectSearchSurfaces(definition, ids, [
            moscow.listing,
            khimki.listing,
          ]);
          const withWholeRegion = {
            ...scope,
            geoAreas: [{ regionCode: 'moscow' }, geoAreas[1]],
          };
          await expectSearchSurfaces(withWholeRegion, ids, [
            moscow.listing,
            troitsk.listing,
            khimki.listing,
          ]);
          await expectSearchSurfaces(
            { ...scope, regionCode: 'moscow', districts: ['Центральный'] },
            ids,
            [moscow.listing, troitsk.listing],
          );
          const narrowed = await call('search', 'POST', {
            ...definition,
            bounds: [37.57, 55.5, 37.7, 55.62],
          });
          assert.equal(narrowed.status, 201);
          assert.deepEqual(listingIdsOf(narrowed), [moscow.listing]);
          for (const legacy of [
            { regionCode: 'moscow' },
            { locality: 'Москва' },
            { district: 'Центральный' },
            { districts: ['Центральный'] },
          ]) {
            assert.equal(
              (await call('search', 'POST', { ...definition, ...legacy }))
                .status,
              400,
            );
          }

          const suggestions = await call(
            'search/locations?' +
              new URLSearchParams({
                kind: 'district',
                regionCode: 'moscow',
                q: 'Центральн',
              }),
            'GET',
          );
          assert.equal(suggestions.status, 200);
          assert.deepEqual(suggestions.data.items, [
            {
              regionCode: 'moscow',
              locality: 'Москва',
              district: 'Центральный',
            },
            {
              regionCode: 'moscow',
              locality: 'Троицк',
              district: 'Центральный',
            },
          ]);
          const saved = await call(
            'account/saved-searches',
            'POST',
            { name: 'Разные районы в двух регионах', definition },
            buyer,
          );
          assert.equal(saved.status, 201);
          savedId = saved.data.id as string;
          const matches = await search.savedSearchMatches(
            searchSchema.parse(saved.data.definition),
            ids,
          );
          assert.deepEqual(
            [...matches.matched].sort(),
            [moscow.listing, khimki.listing].sort(),
          );
          assert.deepEqual(matches.waiting, []);
          await pool.query(
            "UPDATE addresses SET locality='Троицк' WHERE id=$1",
            [moscow.address],
          );
          await expectSearchSurfaces(definition, ids, [khimki.listing]);
          await syncSearchIndex();
          await expectSearchSurfaces(definition, ids, [khimki.listing]);
        } finally {
          if (savedId)
            await call(
              'account/saved-searches/' + savedId,
              'DELETE',
              undefined,
              buyer,
            );
          if (ids.length) {
            await pool.query(
              "UPDATE listings SET status='archived' WHERE id=ANY($1::uuid[])",
              [ids],
            );
            await syncSearchIndex();
          }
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

        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              metroStations: ['Водники', 'Долгопрудная'],
            }),
          ),
          [first],
        );
        const water = { metroStations: ['Водники'] };
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              ...water,
              attributes: { metro_walk_minutes: { max: 7 } },
            }),
          ),
          [],
        );
        const byTransit = {
          ...water,
          attributes: { metro_transit_minutes: { max: 7 } },
        };
        assert.deepEqual(ids(await call('search', 'POST', byTransit)), [first]);
        assert.deepEqual(
          ids(
            await call('search/selection', 'POST', {
              ids: [first, second, third],
              definition: byTransit,
            }),
          ),
          [first],
        );
        const transitMap = await call('search/map', 'POST', {
          ...byTransit,
          bounds: [37, 55, 39, 57],
        });
        assert.equal(transitMap.status, 201);
        assert.equal(transitMap.data.matched, 1);
        assert.deepEqual(
          ids(
            await call('search', 'POST', {
              metroStations: ['Долгопрудная'],
              attributes: { metro_walk_minutes: { max: 18 } },
            }),
          ),
          [first],
        );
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
        const path = '/' + index.alias + '/_search';
        const params = {
          size: 2000,
          query: indexQuery(searchSchema.parse({ bounds })),
          sort: [{ id: 'asc' }],
          track_total_hits: true,
        };
        const original = await index.request(path, 'POST', {
          ...params,
          _source: ['id'],
        });
        const optimized = await index.request(path, 'POST', {
          ...params,
          _source: false,
          stored_fields: '_none_',
        });
        const raw = (
          original.hits as {
            hits: { _id: string; _source: { id: string }; sort: string[] }[];
          }
        ).hits;
        const keys = (optimized.hits as { hits: { sort: string[] }[] }).hits;
        assert.deepEqual(
          raw.map((h) => h._id),
          [first, second].sort(),
        );
        assert.deepEqual(
          keys.map((h) => h.sort),
          raw.map((h) => [h._id]),
        );
        for (const hit of raw) {
          assert.equal(hit._source.id, hit._id);
          assert.deepEqual(hit.sort, [hit._id]);
        }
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
      'recent rentals and the showcase use the same confirmed public terms without exposing private fields',
      async () => {
        const property = randomUUID();
        const id = randomUUID();
        const photo = randomUUID();
        await pool.query(
          `INSERT INTO properties(id,created_by,category_code,address_id,attributes)
           SELECT $1,p.created_by,p.category_code,p.address_id,p.attributes
           FROM properties p JOIN listings l ON l.property_id=p.id WHERE l.id=$2`,
          [property, first],
        );
        await pool.query(
          `INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,description,
                      status,published_at,availability_confirmed_at,terms)
           SELECT $1,$2,source_id,seller_id,'long_rent',50000,'Квартира','Свободна для аренды',
                  'published',now()-interval '1 hour',now(),$3 FROM listings WHERE id=$4`,
          [
            id,
            property,
            {
              prepayment: '2 месяца',
              deposit: 25000,
              commission: 50,
              commissionPayer: 'owner',
              rentalPartnerBonusPercent: 10,
              privateNote: 'hidden-fixture',
            },
            first,
          ],
        );
        try {
          await pool.query(
            `INSERT INTO media (id,listing_id,uploaded_by,kind,original_key,mime,state,variants)
             VALUES ($1,$2,$3,'photo',$4,'image/webp','ready',$5)`,
            [
              photo,
              id,
              seller,
              'original/' + photo,
              {
                small: {
                  width: 100,
                  height: 80,
                  mime: 'image/webp',
                  key: 'preview/' + photo,
                },
              },
            ],
          );
          await pool.query(
            `INSERT INTO bonus_promotion_activations(user_id,listing_id,kind,cost,started_at,ends_at,region_code)
             VALUES ($1,$2,'showcase',300,now(),now()+interval '7 days','moscow')`,
            [seller, id],
          );
          const feed = async () => {
            const response = await call(
              'search/recent?regionCode=moscow',
              'GET',
            );
            assert.equal(response.status, 200);
            const find = (key: string) =>
              (
                response.data[key] as Record<string, unknown>[] | undefined
              )?.find((item) => item.id === id);
            return [find('items'), find('showcase')] as const;
          };
          const detail = await call('listings/' + id + '/public', 'GET');
          assert.equal(detail.status, 200);
          assert.equal(typeof detail.data.availabilityConfirmedAt, 'string');
          for (const card of await feed()) {
            assert.ok(card);
            assert.equal(card.seller_type, 'owner');
            assert.equal(card.moveInAmount, 125000);
            assert.equal(card.noCommission, true);
            assert.equal(
              card.availabilityConfirmedAt,
              detail.data.availabilityConfirmedAt,
            );
            assert.deepEqual(card.rentalTerms, detail.data.rentalTerms);
            assert.doesNotMatch(
              JSON.stringify(card),
              /rental_payment|rentalPartnerBonusPercent|privateNote|hidden-fixture|availability_confirmed_at/,
            );
          }
          // A legacy offer with only a deposit has neither a known fee nor a confirmed date.
          await pool.query(
            `UPDATE listings SET terms='{"deposit":0}'::jsonb WHERE id=$1`,
            [id],
          );
          for (const card of await feed()) {
            assert.ok(card);
            assert.deepEqual(card.rentalTerms, { deposit: 0 });
            for (const field of [
              'moveInAmount',
              'noCommission',
              'availabilityConfirmedAt',
            ])
              assert.equal(field in card, false);
          }
          await pool.query(
            "UPDATE listings SET published_at=now()-interval '15 days' WHERE id=$1",
            [id],
          );
          const [recent, showcase] = await feed();
          assert.equal(recent, undefined);
          assert.equal(showcase?.id, id);
        } finally {
          await pool.query(
            'DELETE FROM bonus_promotion_activations WHERE listing_id=$1',
            [id],
          );
          await pool.query('DELETE FROM media WHERE id=$1', [photo]);
          await pool.query(
            "UPDATE listings SET status='archived' WHERE id=$1",
            [id],
          );
          await syncSearchIndex();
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
        const sellerResults = async (sellerType: string) =>
          call('search/selection', 'POST', {
            ids: [first],
            definition: { sellerType },
          });
        // A publisher with the personal owner role is acting for an agency.
        assert.deepEqual(listingIdsOf(await sellerResults('owner')), []);
        await syncSearchIndex();
        assert.deepEqual(listingIdsOf(await sellerResults('owner')), []);
        const agency = await sellerResults('agency');
        assert.deepEqual(listingIdsOf(agency), [first]);
        assert.equal(
          (agency.data.items as { seller_type: string }[])[0]!.seller_type,
          'agency',
        );
        assert.equal(
          (await call('listings/' + first + '/public', 'GET')).data.sellerType,
          'agency',
        );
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
        const shortPage = await fetch(base + '/v1/search/sitemap?limit=21');
        assert.equal(shortPage.status, 200);
        assert.deepEqual(await shortPage.json(), initial.slice(0, 21));
        const after = await fetch(
          base + '/v1/search/sitemap?limit=21&after=' + initial[19]!.id,
        );
        assert.equal(after.status, 200);
        assert.deepEqual(await after.json(), initial.slice(20, 41));
        for (const bad of ['0', '-1', '1.5', '50000', '1&limit=2']) {
          assert.equal(
            (await fetch(base + '/v1/search/sitemap?limit=' + bad)).status,
            400,
          );
        }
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
