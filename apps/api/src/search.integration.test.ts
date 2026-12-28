import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Operations } from './modules/operations/operations';
import { randomBytes, randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { Database } from './modules/database/database';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { hash } from './common/security';
import { Search, documentOf } from './modules/search/search';
import { SearchIndex } from './modules/search/index';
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
    ]) {
      await pool.query(
        'INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at) VALUES($1,$2,$3,$4,$5,now(),now())',
        [id, id + '@example.test', 'fixture-only', 'Phase3', role],
      );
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
        "INSERT INTO addresses(id,formatted,locality,district,point) VALUES($1,'Москва, Тверская','Москва','Центр',ST_SetSRID(ST_MakePoint($2,$3),4326))",
        [address, lon, lat],
      );
      await pool.query(
        "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,$4)",
        [property, seller, address, { area: 50, rooms, elevator: true }],
      );
      await pool.query(
        "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
        [source],
      );
      await pool.query(
        "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,description,status,published_at) VALUES($1,$2,$3,$4,'sale',$5,'Квартира на Тверской','Светлая квартира','published',now())",
        [id, property, source, seller, price],
      );
    }
    // Exercise upgrading a pre-region strict index, not only clean index creation.
    const legacyMapping = structuredClone(
      (await import('./modules/search/index.js')).listingMapping,
    );
    delete (legacyMapping.mappings.properties as Record<string, unknown>)
      .region_code;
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
        assert.deepEqual(
          (map.data.markers as { listingIds: string[] }[]).flatMap(
            (x) => x.listingIds,
          ),
          [second],
        );
        assert.deepEqual(
          ids(
            await call('search/selection', 'POST', {
              ids: [first, second, third],
              definition: { regionCode: 'moscow' },
            }),
          ),
          [first],
        );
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
    for (const kind of ['agent', 'agency'] as const) {
      await t.test(
        `public ${kind} card follows publication and live owner eligibility`,
        async () => {
          const user = randomUUID(),
            organization = randomUUID();
          const bearer = randomBytes(32).toString('base64url');
          secrets.set(user, bearer);
          await pool.query(
            "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at) VALUES($1,$2,'fixture-only','Private owner',$3,now(),now())",
            [user, user + '@example.test', kind],
          );
          await pool.query(
            "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
            [user, hash(bearer), hash(randomUUID())],
          );
          if (kind === 'agency') {
            await pool.query(
              "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Private agency','agency',$2)",
              [organization, user],
            );
            await pool.query(
              "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
              [organization, user],
            );
          }
          const settings =
            'search/professional-profile' +
            (kind === 'agency' ? '/agency/' + organization : '');
          const save = (published: boolean, actor = user) =>
            call(
              settings,
              'PATCH',
              { name: 'Публичное имя', regionCodes: ['moscow'], published },
              actor,
            );
          const draft = await save(false);
          assert.equal(draft.status, 200);
          assert.equal(draft.data.visible, false);
          const id = draft.data.id as string;
          const lookup = (value = id) =>
            call('search/professionals/' + value, 'GET');
          const directory = async () => {
            const result = await call(
              'search/professionals?regionCode=moscow&kind=' + kind,
              'GET',
            );
            assert.equal(result.status, 200);
            return result.data.items;
          };
          const missing = await lookup(randomUUID());
          const hidden = async () => {
            assert.deepEqual(await lookup(), missing);
            assert.deepEqual(await directory(), []);
          };
          assert.equal(missing.status, 404);
          assert.equal((await lookup('invalid')).status, 404);
          await hidden();
          const published = await save(true);
          assert.equal(published.status, 200);
          assert.equal(published.data.id, id);
          assert.equal(published.data.visible, true);
          const readSettings = async (actor = user) => {
            const result = await call(settings, 'GET', undefined, actor);
            assert.equal(result.status, 200);
            return result.data.profile;
          };
          assert.deepEqual(await readSettings(), published.data);
          const card = await lookup();
          assert.equal(card.status, 200);
          assert.deepEqual(card.data, {
            id,
            kind,
            name: 'Публичное имя',
            regionCodes: ['moscow'],
            avatarUrl: '/professionals/' + id + '/avatar',
            listings: [],
            listingCount: 0,
            listingPageCount: 0,
            listingCountsByRegion: {},
          });
          const summary = { id, kind, name: 'Публичное имя' };
          assert.deepEqual(await directory(), [summary]);
          const linked = async () => {
            const result = await call('listings/' + first + '/public', 'GET');
            assert.equal(result.status, 200);
            return result.data.professionals;
          };
          // A visible listing must not reveal a hidden professional.
          await pool.query(
            'UPDATE listings SET seller_id=$1,organization_id=$2 WHERE id=$3',
            [user, kind === 'agency' ? organization : null, first],
          );
          try {
            assert.deepEqual(await linked(), [summary]);
            const details = await lookup(id + '?regionCode=moscow&page=1');
            assert.equal(details.status, 200);
            assert.equal(details.data.listingCount, 1);
            assert.equal(details.data.listingPageCount, 1);
            assert.deepEqual(details.data.listingCountsByRegion, { moscow: 1 });
            assert.deepEqual(
              (details.data.listings as { id: string }[]).map((l) => l.id),
              [first],
            );
            const elsewhere = await lookup(id + '?regionCode=moscow_oblast');
            assert.equal(elsewhere.data.listingCount, 1);
            assert.equal(elsewhere.data.listingPageCount, 0);
            assert.deepEqual(elsewhere.data.listings, []);
            await pool.query(
              "UPDATE public_professional_regions SET region_code='retired_region' WHERE profile_id=$1",
              [id],
            );
            await hidden();
            assert.deepEqual(await linked(), []);
            assert.deepEqual(await readSettings(), {
              ...published.data,
              regionCodes: ['retired_region'],
              visible: false,
            });
            assert.equal((await save(true)).status, 200);
            assert.deepEqual(await linked(), [summary]);
            assert.equal((await save(false)).status, 200);
            await hidden();
            assert.deepEqual(await linked(), []);
            assert.equal((await save(true)).status, 200);
          } finally {
            await pool.query(
              'UPDATE listings SET seller_id=$1,organization_id=NULL WHERE id=$2',
              [seller, first],
            );
          }
          for (const change of [
            "registration_approval_state='pending'",
            "registration_approval_state='rejected'",
            'email_verified_at=NULL',
            'phone_verified_at=NULL',
            'active=false',
          ]) {
            await pool.query('UPDATE users SET ' + change + ' WHERE id=$1', [
              user,
            ]);
            await hidden();
            await pool.query(
              "UPDATE users SET registration_approval_state='approved',email_verified_at=now(),phone_verified_at=now(),active=true WHERE id=$1",
              [user],
            );
          }
          if (kind === 'agency') {
            await pool.query(
              'UPDATE organizations SET active=false WHERE id=$1',
              [organization],
            );
            await hidden();
            await pool.query(
              'UPDATE organizations SET active=true WHERE id=$1',
              [organization],
            );
            await pool.query(
              "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'admin')",
              [organization, buyer],
            );
            await pool.query(
              'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
              [organization, user],
            );
            assert.equal(
              (await call(settings, 'GET', undefined, user)).status,
              403,
            );
            assert.equal((await save(true)).status, 403);
            const unavailable = { ...published.data, visible: false };
            assert.deepEqual(await readSettings(buyer), unavailable);
            const byManager = await save(true, buyer);
            assert.equal(byManager.status, 200);
            assert.deepEqual(byManager.data, unavailable);
            await hidden();
            await pool.query(
              "UPDATE memberships SET active=true,role='admin' WHERE organization_id=$1 AND user_id=$2",
              [organization, user],
            );
            assert.deepEqual(await readSettings(), unavailable);
            assert.deepEqual((await save(true)).data, unavailable);
            await hidden();
            await pool.query(
              "UPDATE memberships SET role='owner' WHERE organization_id=$1 AND user_id=$2",
              [organization, user],
            );
            assert.deepEqual(await readSettings(buyer), published.data);
          }
          assert.deepEqual(await lookup(), card);
          assert.equal((await save(false)).status, 200);
          await hidden();
        },
      );
    }
    const updateProperty = (id: string, category: string, attributes: object) =>
      pool.query(
        'UPDATE properties p SET category_code=$2,attributes=$3 FROM listings l WHERE l.id=$1 AND l.property_id=p.id',
        [id, category, attributes],
      );
    await t.test(
      'land area, land status and automatic gates filter indexed sales, map and selection',
      async () => {
        const check = async (
          category: string,
          attributes: object,
          expected: string[],
        ) => {
          const definition = {
            category,
            dealType: 'sale',
            attributes,
            bounds: [37, 55, 38, 56],
          };
          const list = await call('search', 'POST', definition);
          assert.equal(list.status, 201);
          assert.equal(list.data.total, expected.length);
          assert.deepEqual(
            (list.data.items as { id: string }[]).map((item) => item.id),
            expected,
          );
          const map = await call('search/map', 'POST', definition);
          assert.equal(map.status, 201);
          const markers = map.data.markers as { listingIds: string[] }[];
          assert.deepEqual(
            markers.flatMap((m) => m.listingIds),
            expected,
          );
          const selection = await call('search/selection', 'POST', {
            ids: [first, second],
            definition,
          });
          assert.equal(selection.status, 201);
          assert.deepEqual(
            (selection.data.items as { id: string }[]).map((item) => item.id),
            expected,
          );
        };
        try {
          await updateProperty(first, 'house', {
            area: 100,
            land_area: 600,
            land_status: 'ИЖС',
          });
          await updateProperty(second, 'commercial', {
            area: 90,
            automatic_gates: true,
          });
          while (await search.sync()) {
            /* Refresh the index before querying the sales. */
          }
          await check('house', { land_area: { min: 600 } }, [first]);
          await check('house', { land_area: { max: 599 } }, []);
          await check('house', { land_status: 'ИЖС' }, [first]);
          await check('house', { land_status: 'ЛПХ' }, []);
          await check('commercial', { automatic_gates: true }, [second]);
          await check('commercial', { automatic_gates: false }, []);
        } finally {
          for (const [id, rooms] of [
            [first, 2],
            [second, 3],
          ] as const)
            await updateProperty(id, 'apartment', {
              area: 50,
              rooms,
              elevator: true,
            });
          while (await search.sync()) {
            /* Restore the apartment fixtures. */
          }
        }
      },
    );
    await t.test(
      'regional search combines house rental terms and commercial filters with live indexed data',
      async () => {
        const change = async (
          id: string,
          category: string,
          attributes: object,
          deal: string,
          terms: object,
        ) => {
          await updateProperty(id, category, attributes);
          await pool.query(
            'UPDATE listings SET deal_type=$2,terms=$3 WHERE id=$1',
            [id, deal, terms],
          );
        };
        const lookup = async (regionCode: string, filters: object) => {
          const response = await call('search', 'POST', {
            regionCode,
            ...filters,
          });
          assert.equal(response.status, 201);
          return (response.data.items as { id: string }[]).map((l) => l.id);
        };
        try {
          await change(
            first,
            'commercial',
            {
              area: 65,
              commercial_property_type: 'Офис',
              separate_entrance: true,
            },
            'long_rent',
            { deposit: 0, commission: 20, utilitiesIncluded: false },
          );
          await change(
            second,
            'house',
            { area: 100, highway: 'М-4', highway_distance: 8 },
            'short_rent',
            {
              guestCapacity: 4,
              availableFrom: '2027-01-01',
              availableUntil: '2027-01-31',
              minimumNights: 2,
            },
          );
          while (await search.sync()) {
            /* Index both sets of terms. */
          }
          const office = {
            category: 'commercial',
            dealType: 'long_rent',
            attributes: {
              commercial_property_type: 'Офис',
              separate_entrance: true,
              rent_deposit: { max: 0 },
              rent_commission: { max: 20 },
              utilities_included: false,
            },
          };
          const house = {
            category: 'house',
            dealType: 'short_rent',
            attributes: {
              highway: 'М-4',
              highway_distance: { max: 8 },
              guest_capacity: { min: 4 },
              rental_available_from: { max: 20270105 },
              rental_available_until: { min: 20270107 },
              rental_minimum_nights: { max: 2 },
            },
          };
          assert.deepEqual(await lookup('moscow', office), [first]);
          assert.deepEqual(await lookup('moscow_oblast', office), []);
          assert.deepEqual(await lookup('moscow_oblast', house), [second]);
          assert.deepEqual(await lookup('moscow', house), []);
          assert.deepEqual(
            await lookup('moscow_oblast', {
              ...house,
              attributes: { ...house.attributes, guest_capacity: { min: 5 } },
            }),
            [],
          );
        } finally {
          for (const [id, rooms] of [
            [first, 2],
            [second, 3],
          ] as const)
            await change(
              id,
              'apartment',
              { area: 50, rooms, elevator: true },
              'sale',
              {},
            );
          while (await search.sync()) {
            /* Restore the apartment fixtures. */
          }
        }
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
      'map/list bounds, polygon and correct manual coordinates',
      async () => {
        const bounds = [37.5, 55.6, 37.8, 55.9];
        const list = await call('search', 'POST', { bounds });
        assert.equal((list.data.items as unknown[]).length, 2);
        const map = await call('search/map', 'POST', { bounds });
        assert.equal(map.data.matched, 2);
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
          (
            (await (
              await fetch(base + '/v1/search/sitemap/partitions')
            ).json()) as { cursors: unknown[] }
          ).cursors,
          [null],
        );
      },
    );
  } finally {
    await index.request('/' + index.alias + '-*', 'DELETE');
    await app.close();
    await pool.end();
  }
});
