import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { staffBearerHash } from './test-helpers/staff-session';
import { migrate } from './modules/database/migrate';
import { Geocoder } from './modules/geo/geo';
import { SearchIndex } from './modules/search/index';
import { Search } from './modules/search/search';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

type Revision = {
  id: string;
  version: number;
  moderationCaseId: string;
  fields: { address: typeof canonical };
};

const original = {
  formatted: 'Москва, Тверская улица, 17',
  locality: 'Москва',
  regionCode: 'moscow',
  district: 'Тверской',
  latitude: 55.76,
  longitude: 37.61,
};
const canonical = {
  formatted: 'Москва, Лесная улица, 5',
  locality: 'Москва',
  regionCode: 'moscow',
  district: 'Тверской',
  latitude: 55.776,
  longitude: 37.589,
};

test('a verified relocation is private until approval and an attached property keeps its hierarchy', async () => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  let providerCalls = 0;
  let providerAvailable = true;
  let app: INestApplication | undefined;
  try {
    await migrate(pool);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Geocoder)
      .useValue({
        lookup: async (query: string, scope: Record<string, unknown>) => {
          providerCalls++;
          if (!providerAvailable) throw new Error('test provider unavailable');
          assert.equal(query, canonical.formatted);
          assert.deepEqual(scope, {
            regionCode: canonical.regionCode,
            locality: canonical.locality,
          });
          return [canonical];
        },
      })
      .compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    configure(app);
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/v1';
    async function account(role: 'owner' | 'developer' | 'admin') {
      const id = randomUUID();
      const bearer = token();
      await pool.query(
        `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at)
         VALUES($1,$2,'fixture','Проверка правки адреса',$3,now(),now())`,
        [id, id + '@e2e.test', role],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
         VALUES($1,$2,$3,now()+interval '1 day')`,
        [
          id,
          role === 'admin' ? staffBearerHash(bearer) : hash(bearer),
          hash(token()),
        ],
      );
      return { id, bearer };
    }

    const owner = await account('owner');
    const outsider = await account('owner');
    const reviewer = await account('admin');
    const developer = await account('developer');
    const address = (
      await pool.query<{ id: string }>(
        `INSERT INTO addresses(formatted,locality,region_code,district,point,provider,provider_reference)
         VALUES($1,$2,$3,$4,ST_SetSRID(ST_MakePoint($5,$6),4326),'openstreetmap','legacy-fixture')
         RETURNING id`,
        [
          original.formatted,
          original.locality,
          original.regionCode,
          original.district,
          original.longitude,
          original.latitude,
        ],
      )
    ).rows[0]!.id;
    const attributes = { area: 55, rooms: 2, kitchen_area: 10 };
    const property = (
      await pool.query<{ id: string }>(
        `INSERT INTO properties(created_by,category_code,address_id,attributes)
         VALUES($1,'apartment',$2,$3) RETURNING id`,
        [owner.id, address, attributes],
      )
    ).rows[0]!.id;
    const makeListing = async (
      sellerId: string,
      propertyId: string,
      organizationId?: string,
    ) =>
      (
        await pool.query<{ id: string }>(
          `WITH source AS (
             INSERT INTO listing_sources(kind,organization_id)
             VALUES(CASE WHEN $3::uuid IS NULL THEN 'direct' ELSE 'developer' END,$3)
             RETURNING id
           )
           INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,title,price,description,terms,status,published_at)
           SELECT $2,source.id,$1,$3,'sale','Проверка адреса',1000000,
             'Достаточно длинное описание объекта для проверки правки адреса.',
             '{"contactMode":"messages"}','published',now()
           FROM source RETURNING id`,
          [sellerId, propertyId, organizationId ?? null],
        )
      ).rows[0]!.id;
    const listing = await makeListing(owner.id, property);
    const sibling = await makeListing(owner.id, property);
    await pool.query(
      `INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants)
       SELECT $1,$2,'photo','fixtures/'||i,'image/png','ready','{"small":{"key":"fixture","mime":"image/png","width":800,"height":600}}'
       FROM generate_series(1,5) i`,
      [listing, owner.id],
    );
    const search = app.get(Search);
    const index = app.get(SearchIndex);
    await search.reindex();
    const indexedAddress = async (id = listing) => {
      const { _source } = await index.request(
        '/' + index.alias + '/_doc/' + id,
      );
      return (_source as { address: string }).address;
    };

    async function request<T>(
      path: string,
      method: string,
      expected: number,
      bearer?: string,
      body?: unknown,
    ): Promise<T> {
      const response = await fetch(base + path, {
        method,
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
          ...(bearer && { Authorization: 'Bearer ' + bearer }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      assert.equal(response.status, expected, await response.clone().text());
      return (await response.json()) as T;
    }
    const path = '/listings/' + listing + '/active-edit';
    const decisionPath = (revision: Revision) =>
      '/admin/moderation/' + revision.moderationCaseId;
    const snapshot = (id = listing) =>
      request<{
        availabilityConfirmedAt?: string;
        property: {
          id: string;
          formatted: string;
          district: string;
          longitude: number;
          latitude: number;
          attributes: Record<string, unknown>;
        };
      }>('/listings/' + id + '/public', 'GET', 200);
    const readSearchAddress = async (id = listing) =>
      (
        await pool.query<{ address: string }>(
          'SELECT address FROM public_search_listings WHERE id=$1',
          [id],
        )
      ).rows[0]?.address;
    const addressCount = async () =>
      Number(
        (await pool.query('SELECT count(*) FROM addresses')).rows[0].count,
      );

    assert.deepEqual(await request(path, 'GET', 200, owner.bearer), {
      addressChangeAllowed: true,
      revision: null,
    });
    const body = { version: 1, propertyVersion: 1, address: canonical };
    await request(path, 'PATCH', 403, outsider.bearer, body);
    assert.equal(providerCalls, 0);
    await request(path, 'PATCH', 400, owner.bearer, {
      ...body,
      address: { ...canonical, regionCode: undefined },
    });
    await request(path, 'PATCH', 400, owner.bearer, {
      ...body,
      address: { ...canonical, latitude: canonical.latitude + 0.1 },
    });

    const countBefore = await addressCount();
    const proposed = await request<{ state: string; revision: Revision }>(
      path,
      'PATCH',
      200,
      owner.bearer,
      {
        ...body,
        mode: 'draft',
        address: {
          ...canonical,
          district: 'Произвольный район',
          latitude: canonical.latitude + 0.00005,
        },
      },
    );
    assert.equal(proposed.state, 'draft');
    assert.deepEqual(proposed.revision.fields.address, canonical);
    assert.equal(await addressCount(), countBefore);
    assert.equal((await snapshot()).property.formatted, original.formatted);
    assert.equal(await readSearchAddress(), original.formatted);
    assert.equal(await indexedAddress(), original.formatted);
    const revision = {
      id: proposed.revision.id,
      version: proposed.revision.version,
    };
    await request(path, 'PATCH', 409, owner.bearer, {
      ...body,
      propertyVersion: 2,
      revision,
    });
    await request(path, 'PATCH', 409, owner.bearer, {
      ...body,
      revision: { ...revision, version: revision.version + 1 },
    });
    providerAvailable = false;
    const pending = await request<{ state: string; revision: Revision }>(
      path,
      'PATCH',
      200,
      owner.bearer,
      { ...body, revision },
    );
    assert.equal(pending.state, 'pending');
    assert.equal(await addressCount(), countBefore);
    assert.equal(await readSearchAddress(), original.formatted);
    assert.equal(await indexedAddress(), original.formatted);
    const materials = await request<{
      property: {
        address: string;
        originalAddress: string;
        proposedAddress: typeof canonical;
      };
    }>(
      decisionPath(pending.revision) + '/materials',
      'GET',
      200,
      reviewer.bearer,
    );
    assert.equal(materials.property.address, canonical.formatted);
    assert.equal(materials.property.originalAddress, original.formatted);
    assert.deepEqual(materials.property.proposedAddress, canonical);
    await request(
      decisionPath(pending.revision) + '/decision',
      'POST',
      201,
      reviewer.bearer,
      {
        decision: 'reject',
        reason: 'Проверка отклонения синтетического адреса.',
      },
    );
    assert.equal(await addressCount(), countBefore);
    assert.equal((await snapshot()).property.formatted, original.formatted);

    providerAvailable = true;
    const accessible = {
      ...attributes,
      accessible_building_entrance: false,
      accessible_elevator_90cm: true,
      interior_door_width: 'cm_62_64',
    };
    await request(path, 'PATCH', 400, owner.bearer, {
      ...body,
      mode: 'draft',
      attributes: { ...accessible, entrance_door_width: 'cm_62_64' },
    });
    const approvedPending = await request<{
      state: string;
      revision: Revision;
    }>(path, 'PATCH', 200, owner.bearer, { ...body, attributes: accessible });
    assert.equal(approvedPending.state, 'pending');
    assert.equal(
      (await snapshot()).property.attributes.accessible_elevator_90cm,
      undefined,
    );
    providerAvailable = false;
    await request(
      decisionPath(approvedPending.revision) + '/decision',
      'POST',
      201,
      reviewer.bearer,
      {
        decision: 'approve',
        reason: 'Проверка одобрения на синтетической базе.',
      },
    );
    assert.equal(await addressCount(), countBefore + 1);
    const relocated = (await snapshot()).property;
    assert.notEqual(relocated.id, property);
    assert.equal(relocated.formatted, canonical.formatted);
    assert.equal(relocated.district, canonical.district);
    assert.equal(relocated.latitude, canonical.latitude);
    assert.equal(relocated.longitude, canonical.longitude);
    assert.deepEqual(relocated.attributes, accessible);
    assert.equal((await snapshot(sibling)).property.id, property);
    assert.equal(
      (await snapshot(sibling)).property.formatted,
      original.formatted,
    );
    assert.equal(await readSearchAddress(), canonical.formatted);
    assert.equal(await readSearchAddress(sibling), original.formatted);
    assert.ok(await search.sync());
    assert.equal(await indexedAddress(), canonical.formatted);
    assert.equal(await indexedAddress(sibling), original.formatted);
    assert.deepEqual(
      (
        await pool.query(
          'SELECT provider,provider_reference FROM addresses WHERE id=$1',
          [address],
        )
      ).rows[0],
      { provider: 'openstreetmap', provider_reference: 'legacy-fixture' },
    );
    await request(path, 'PATCH', 409, owner.bearer, body);

    // The sibling now has its own property. Moving it in place must reset
    // the confirmation even though its price, terms and property ID are unchanged.
    await pool.query(
      `INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants)
       SELECT $1,$2,'photo','fixtures/sibling/'||i,'image/png','ready','{"small":{"key":"fixture","mime":"image/png","width":800,"height":600}}'
       FROM generate_series(1,5) i`,
      [sibling, owner.id],
    );
    const siblingPath = '/listings/' + sibling;
    await request(
      siblingPath + '/confirm-availability',
      'POST',
      201,
      owner.bearer,
      { version: 1 },
    );
    const confirmed = (await snapshot(sibling)).availabilityConfirmedAt;
    assert.ok(confirmed);
    providerAvailable = true;
    const change = await request<{ revision: Revision }>(
      siblingPath + '/active-edit',
      'PATCH',
      200,
      owner.bearer,
      body,
    );
    assert.equal((await snapshot(sibling)).availabilityConfirmedAt, confirmed);
    await request(
      decisionPath(change.revision) + '/decision',
      'POST',
      201,
      reviewer.bearer,
      {
        decision: 'approve',
        reason: 'Проверка подтверждения после переезда.',
      },
    );
    const moved = await snapshot(sibling);
    assert.equal(moved.property.id, property);
    assert.equal(moved.property.formatted, canonical.formatted);
    assert.equal(moved.availabilityConfirmedAt, undefined);
    await search.sync();
    const updatedDoc = await index.request(
      '/' + index.alias + '/_doc/' + sibling,
    );
    assert.ok(
      (updatedDoc._source as { availability_confirmed_at?: string })
        .availability_confirmed_at == null,
    );

    const org = (
      await pool.query<{ id: string }>(
        "INSERT INTO organizations(name,kind,created_by) VALUES('Проект','developer',$1) RETURNING id",
        [developer.id],
      )
    ).rows[0]!.id;
    await pool.query(
      "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
      [org, developer.id],
    );
    const attached = (
      await pool.query<{ id: string }>(
        `WITH building AS (
           INSERT INTO buildings(organization_id,address_id,name)
           VALUES($1,$2,'Корпус') RETURNING id
         )
         INSERT INTO properties(created_by,organization_id,category_code,address_id,building_id,attributes)
         SELECT $3,$1,'new_build',$2,id,$4 FROM building RETURNING id`,
        [org, address, developer.id, attributes],
      )
    ).rows[0]!.id;
    const attachedListing = await makeListing(developer.id, attached, org);
    const attachedPath = '/listings/' + attachedListing + '/active-edit';
    assert.deepEqual(
      await request(attachedPath, 'GET', 200, developer.bearer),
      {
        addressChangeAllowed: false,
        revision: null,
      },
    );
    const callsBefore = providerCalls;
    await request(attachedPath, 'PATCH', 409, developer.bearer, body);
    assert.equal(providerCalls, callsBefore);
    await request(attachedPath, 'PATCH', 200, developer.bearer, {
      version: 1,
      propertyVersion: 1,
      mode: 'draft',
      attributes: { ...attributes, accessible_unit_entrance: true },
    });
    const catalogue = await request<{ code: string; required: boolean }[]>(
      '/categories/apartment/attributes',
      'GET',
      200,
    );
    assert.equal(
      catalogue.find(({ code }) => code === 'entrance_door_width')?.required,
      false,
    );
    const houses = await request<{ code: string }[]>(
      '/categories/house/attributes',
      'GET',
      200,
    );
    assert.ok(!houses.some(({ code }) => code === 'entrance_door_width'));
  } finally {
    if (app) await app.close();
    await pool.end();
  }
});
