import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { Audit } from './modules/audit/audit';
import { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';
import { expirePublications } from './modules/listings/publication-expiry';

type Account = { id: string; secret: string };
type Offer = {
  id: string;
  status: string;
  version: number;
  published_at: string;
  unpublished_at?: string | null;
  can_restore_archive?: boolean;
  cover_photo_id?: string | null;
  photo_ids?: string[];
  rooms?: string | null;
  floor?: string | null;
  floors?: string | null;
  living_area?: string | null;
  recorded_views?: number | null;
  daily_views?: number[] | null;
};

test('publication lifetime, renewal and seller cabinet counts', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await migrate(pool);
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  configure(app);
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/v1';
    const expire = () => expirePublications(app.get(Database), app.get(Audit));
    async function account(): Promise<Account> {
      const id = randomUUID(),
        secret = token();
      await pool.query(
        `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at)
         VALUES ($1,$2,'fixture','Publication lifetime','owner',now(),now())`,
        [id, id + '@example.test'],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
         VALUES ($1,$2,$3,now()+interval '1 day')`,
        [id, hash(secret), hash(token())],
      );
      return { id, secret };
    }
    async function offer(
      owner: Account,
      status: string,
      age: string | null = null,
    ) {
      const result = await pool.query<{ id: string }>(
        `WITH address AS (
           INSERT INTO addresses(formatted,locality,point)
           VALUES ('Тверская 17','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326)) RETURNING id
         ), property AS (
           INSERT INTO properties(created_by,category_code,address_id,attributes)
           SELECT $1,'apartment',id,'{"area":55,"kitchen_area":10}' FROM address RETURNING id
         ), source AS (
           INSERT INTO listing_sources(kind) VALUES ('direct') RETURNING id
         )
         INSERT INTO listings(property_id,source_id,seller_id,deal_type,title,price,description,status,created_at,published_at)
         SELECT property.id,source.id,$1,CASE WHEN $2='rented' THEN 'long_rent' ELSE 'sale' END,'Квартира',1000000,'Квартира на Тверской',$2,
           now()-interval '3 months',now()-$3::interval FROM property,source RETURNING id`,
        [owner.id, status, age],
      );
      return result.rows[0]!.id;
    }
    function request(
      path: string,
      actor?: Account,
      body?: unknown,
      key?: string,
      method = body === undefined ? 'GET' : 'POST',
    ) {
      return fetch(base + path, {
        method,
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          ...(actor && { Authorization: 'Bearer ' + actor.secret }),
          ...(key && { 'Idempotency-Key': key }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    }
    async function ok<T>(response: Promise<Response>): Promise<T> {
      const result = await response;
      assert.ok(result.ok, result.status + ' ' + (await result.clone().text()));
      return (await result.json()) as T;
    }
    const list = (owner: Account, status: string) =>
      ok<Offer[]>(request('/listings?status=' + status + '&limit=100', owner));
    const summary = (owner: Account) => ok(request('/listings/summary', owner));
    const renew = (
      id: string,
      owner: Account | undefined,
      version: number,
      key?: string,
    ) => request('/listings/' + id + '/renew', owner, { version }, key);

    await t.test(
      'only the author confirms a live offer without renewal or editorial side effects',
      async () => {
        const owner = await account();
        const stranger = await account();
        const id = await offer(owner, 'published', '2 days');
        const route = '/listings/' + id;
        const view = () =>
          ok<{ version: number; availabilityConfirmedAt?: string }>(
            request(route + '/public'),
          );
        const confirm = (user?: Account, version = 1, key?: string) =>
          request(route + '/confirm-availability', user, { version }, key);
        const saved = async () =>
          (
            await pool.query(
              'SELECT published_at,updated_at,status,version FROM listings WHERE id=$1',
              [id],
            )
          ).rows[0];
        const before = await saved();
        assert.equal((await view()).availabilityConfirmedAt, undefined);
        const key = randomUUID();
        assert.equal((await confirm(undefined, 1, key)).status, 401);
        assert.equal((await confirm(owner)).status, 400);
        assert.equal((await confirm(stranger, 1, key)).status, 403);
        assert.equal((await confirm(owner, 2, randomUUID())).status, 409);
        assert.equal(
          (
            await request(
              route + '/confirm-availability',
              owner,
              { version: 1, availabilityConfirmedAt: '2030-01-01' },
              randomUUID(),
            )
          ).status,
          400,
        );
        const receipt = await ok<{ availabilityConfirmedAt: string }>(
          confirm(owner, 1, key),
        );
        assert.ok(Number.isFinite(Date.parse(receipt.availabilityConfirmedAt)));
        assert.deepEqual(await ok(confirm(owner, 1, key)), receipt);
        assert.equal(
          (await view()).availabilityConfirmedAt,
          receipt.availabilityConfirmedAt,
        );
        assert.deepEqual(await saved(), before);
        await pool.query('UPDATE listings SET price=price+100 WHERE id=$1', [
          id,
        ]);
        assert.equal((await view()).availabilityConfirmedAt, undefined);
        await ok(confirm(owner, 1, randomUUID()));
        await pool.query("UPDATE listings SET status='paused' WHERE id=$1", [
          id,
        ]);
        assert.equal((await confirm(owner, 1, randomUUID())).status, 409);
        assert.equal(
          (
            await pool.query(
              'SELECT availability_confirmed_at FROM listings WHERE id=$1',
              [id],
            )
          ).rows[0].availability_confirmed_at,
          null,
        );
      },
    );

    await t.test(
      'the deadline immediately hides public offers, frees owner capacity and preserves the record through archiving',
      async () => {
        const owner = await account();
        const inside = await offer(owner, 'published', '719 hours 55 minutes');
        const expired = await offer(owner, 'published', '720 hours');
        assert.equal(
          (await request('/listings/' + inside + '/public')).status,
          200,
        );
        assert.equal(
          (await request('/listings/' + expired + '/public')).status,
          404,
        );
        const quota = await ok<{ publishedObjects: number }>(
          request('/account/publication-quota', owner),
        );
        assert.equal(quota.publishedObjects, 1);
        assert.deepEqual(
          (await list(owner, 'published')).map((item) => item.id),
          [inside],
        );
        assert.deepEqual(await summary(owner), {
          total: 2,
          sale: 2,
          rent: 0,
          active: 1,
          drafts: 0,
          removed: 1,
          archived: 0,
          needsAction: 1,
        });
        const publicRows = await pool.query(
          'SELECT id FROM public_search_listings WHERE id=ANY($1::uuid[])',
          [[inside, expired]],
        );
        assert.deepEqual(publicRows.rows, [{ id: inside }]);
        const [removed] = await list(owner, 'paused');
        assert.equal(removed?.id, expired);
        assert.equal(removed.version, 2);
        const deadline = new Date(
          Date.parse(removed.published_at) + 720 * 3600_000,
        ).toISOString();
        assert.equal(removed.unpublished_at, deadline);
        assert.equal(
          (await renew(expired, owner, 1, randomUUID())).status,
          409,
        );
        assert.equal(
          (await renew(expired, owner, removed.version, randomUUID())).status,
          409,
        );
        const archived = await ok<Offer>(
          request(
            '/listings/' + expired + '/transitions',
            owner,
            {
              version: removed.version,
              status: 'archived',
            },
            randomUUID(),
          ),
        );
        assert.equal(archived.status, 'archived');
        await expire();
        assert.equal(
          (await list(owner, 'archived'))[0]?.unpublished_at,
          deadline,
        );
        assert.deepEqual(
          (await list(owner, 'archived')).map((item) => item.id),
          [expired],
        );
        assert.equal(
          (await request('/listings/' + expired + '/public')).status,
          404,
        );
        assert.deepEqual(await summary(owner), {
          total: 2,
          sale: 2,
          rent: 0,
          active: 1,
          drafts: 0,
          removed: 0,
          archived: 1,
          needsAction: 0,
        });
      },
    );

    await t.test(
      'archiving a paused listing keeps the actual removal time',
      async () => {
        const owner = await account();
        const id = await offer(owner, 'published', '2 days');
        const [active] = await list(owner, 'published');
        assert.equal(active?.unpublished_at, null);
        const transition = (status: string, version: number) =>
          ok<Offer>(
            request(
              '/listings/' + id + '/transitions',
              owner,
              { status, version },
              randomUUID(),
            ),
          );
        const paused = await transition('paused', active.version);
        const { rows } = await pool.query<{ created_at: Date }>(
          "SELECT created_at FROM listing_history WHERE listing_id=$1 AND event='listing.status.changed'",
          [id],
        );
        const stopped = rows[0]!.created_at.toISOString();
        assert.equal((await list(owner, 'paused'))[0]?.unpublished_at, stopped);
        await transition('archived', paused.version);
        assert.equal(
          (await list(owner, 'archived'))[0]?.unpublished_at,
          stopped,
        );
      },
    );

    await t.test(
      'cabinet galleries contain only visible ready photos in cover order',
      async () => {
        const owner = await account();
        const stranger = await account();
        const id = await offer(owner, 'draft');
        const empty = await offer(owner, 'draft');
        await pool.query(
          `UPDATE properties SET attributes=attributes || '{"rooms":0,"floor":7,"floors":16,"living_area":27.5}'
           WHERE id=(SELECT property_id FROM listings WHERE id=$1)`,
          [id],
        );
        const first = randomUUID();
        const second = randomUUID();
        const imported = randomUUID();
        const small = {
          small: { key: 'fixture', mime: 'image/png', width: 800, height: 600 },
        };
        for (const [photoId, kind, state, manual, feed, variants] of [
          [randomUUID(), 'floor_plan', 'ready', null, null, small],
          [randomUUID(), 'photo', 'queued', 0, null, small],
          [randomUUID(), 'photo', 'ready', 1, null, {}],
          [imported, 'photo', 'ready', null, 0, small],
          [second, 'photo', 'ready', 3, null, small],
          [first, 'photo', 'ready', 2, null, small],
        ] as const) {
          await pool.query(
            `INSERT INTO media(id,listing_id,uploaded_by,kind,original_key,mime,state,
                               manual_photo_position,feed_photo_position,variants)
             VALUES ($1,$2,$3,$4,'fixtures/gallery','image/png',$5,$6,$7,$8)`,
            [photoId, id, owner.id, kind, state, manual, feed, variants],
          );
        }
        const rows = await list(owner, 'draft');
        const gallery = rows.find((row) => row.id === id);
        const blank = rows.find((row) => row.id === empty);
        assert.equal(gallery?.cover_photo_id, first);
        assert.deepEqual(gallery.photo_ids, [first, second, imported]);
        assert.equal(gallery.rooms, '0');
        assert.equal(gallery.floor, '7');
        assert.equal(gallery.floors, '16');
        assert.equal(gallery.living_area, '27.5');
        assert.equal(blank?.cover_photo_id, null);
        assert.deepEqual(blank.photo_ids, []);
        assert.equal(blank.rooms, null);
        assert.equal(blank.floors, null);
        assert.equal(blank.living_area, null);
        assert.deepEqual(await list(stranger, 'draft'), []);
      },
    );

    await t.test(
      'restoring an archived manual offer preserves the record and keeps it out of the catalogue',
      async () => {
        const owner = await account();
        const stranger = await account();
        const id = await offer(owner, 'archived', '2 days');
        const {
          rows: [photo],
        } = await pool.query<{ id: string }>(
          `INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants)
           VALUES ($1,$2,'photo','fixtures/archive','image/png','ready','{"small":{"key":"fixture","mime":"image/png","width":800,"height":600}}')
           RETURNING id`,
          [id, owner.id],
        );
        await pool.query(
          'INSERT INTO listing_activity_totals(listing_id,recorded_views) VALUES ($1,27)',
          [id],
        );
        const archived = (await list(owner, 'archived'))[0]!;
        assert.equal(archived.can_restore_archive, true);
        assert.equal(archived.unpublished_at, null);
        assert.equal(archived.cover_photo_id, photo!.id);
        assert.deepEqual(archived.photo_ids, [photo!.id]);
        const path = '/listings/' + id + '/transitions';
        const update = { status: 'paused', version: archived.version };
        assert.equal(
          (await request(path, stranger, update, randomUUID())).status,
          403,
        );
        assert.equal(
          (
            await request(
              path,
              owner,
              { ...update, status: 'processing' },
              randomUUID(),
            )
          ).status,
          409,
        );
        const key = randomUUID();
        const restored = await ok<Offer>(request(path, owner, update, key));
        assert.equal(restored.id, id);
        assert.equal(restored.status, 'paused');
        assert.equal(restored.published_at, archived.published_at);
        assert.equal(restored.version, archived.version + 1);
        assert.deepEqual(
          await ok<Offer>(request(path, owner, update, key)),
          restored,
        );
        assert.equal(
          (await request(path, owner, update, randomUUID())).status,
          409,
        );
        const [paused] = await list(owner, 'paused');
        assert.equal(paused?.id, id);
        assert.equal(paused?.can_restore_archive, false);
        assert.equal(paused?.cover_photo_id, photo!.id);
        assert.deepEqual(paused?.photo_ids, [photo!.id]);
        assert.equal(paused?.recorded_views, 27);
        assert.equal((await list(owner, 'archived')).length, 0);
        assert.equal(
          (await request('/listings/' + id + '/public')).status,
          404,
        );
      },
    );

    await t.test(
      'renewing a live publication restarts its clock exactly once without a moderation case or extra monthly publication',
      async () => {
        const owner = await account(),
          stranger = await account();
        const id = await offer(owner, 'published', '29 days');
        await pool.query(
          `UPDATE listings SET published_at=greatest(published_at,
            date_trunc('month',now() AT TIME ZONE 'Europe/Moscow') AT TIME ZONE 'Europe/Moscow')
           WHERE id=$1`,
          [id],
        );
        await pool.query(
          `INSERT INTO listing_history(listing_id,actor_id,event,before_data,after_data,created_at)
         SELECT id,$2,'listing.status.changed','{"status":"moderation"}','{"status":"published"}',published_at
         FROM listings WHERE id=$1`,
          [id, owner.id],
        );
        const used = async () =>
          (
            await ok<{ monthly: { used: number } }>(
              request('/account/publication-quota', owner),
            )
          ).monthly.used;
        assert.equal(await used(), 1);
        const key = randomUUID();
        assert.equal((await renew(id, undefined, 1, key)).status, 401);
        assert.ok(
          [403, 404].includes((await renew(id, stranger, 1, key)).status),
        );
        assert.equal((await renew(id, owner, 1)).status, 400);
        const start = (
          await pool.query<{ at: Date }>('SELECT clock_timestamp() AS at')
        ).rows[0]!.at;
        const renewed = await ok<Offer>(renew(id, owner, 1, key));
        assert.equal(renewed.id, id);
        assert.equal(renewed.status, 'published');
        assert.equal(renewed.version, 2);
        const saved = (
          await pool.query<{ published_at: Date; deadline: Date; at: Date }>(
            'SELECT published_at,listing_publication_expires_at(published_at) AS deadline,clock_timestamp() AS at FROM listings WHERE id=$1',
            [id],
          )
        ).rows[0]!;
        assert.equal(renewed.published_at, saved.published_at.toISOString());
        assert.ok(
          saved.published_at >= start && saved.published_at <= saved.at,
        );
        assert.equal(
          saved.deadline.getTime() - saved.published_at.getTime(),
          30 * 24 * 3600_000,
        );
        assert.deepEqual(await ok(renew(id, owner, 1, key)), renewed);
        assert.equal((await renew(id, owner, 1, randomUUID())).status, 409);
        assert.equal((await renew(id, owner, 2, key)).status, 409);
        const results = await Promise.all([
          renew(id, owner, 2, randomUUID()),
          renew(id, owner, 2, randomUUID()),
        ]);
        assert.equal(results.filter((response) => response.ok).length, 1);
        assert.equal(
          results.filter((response) => response.status === 409).length,
          1,
        );
        await expire();
        const [current] = await list(owner, 'published');
        assert.equal(current?.id, id);
        assert.equal(current.version, 3);
        assert.equal(
          (await request('/listings/' + id + '/public')).status,
          200,
        );
        assert.equal(await used(), 1);
        assert.equal(
          (
            await pool.query(
              'SELECT id FROM moderation_cases WHERE listing_id=$1',
              [id],
            )
          ).rowCount,
          0,
        );
      },
    );

    await t.test(
      'expiry is durable, audited once and keeps the listing available to the seller',
      async () => {
        const owner = await account();
        const id = await offer(owner, 'published', '31 days');
        await expire();
        await expire();
        const [row] = (
          await pool.query<{ status: string; version: number }>(
            'SELECT status,version FROM listings WHERE id=$1',
            [id],
          )
        ).rows;
        assert.deepEqual(row, { status: 'paused', version: 2 });
        assert.equal((await request('/listings/' + id, owner)).status, 200);
        const history = await pool.query(
          'SELECT actor_id FROM listing_history WHERE listing_id=$1 AND event=$2',
          [id, 'listing.publication.expired'],
        );
        assert.deepEqual(history.rows, [{ actor_id: null }]);
        const quota = await ok<{ publishedObjects: number; remaining: number }>(
          request('/account/publication-quota', owner),
        );
        assert.equal(quota.publishedObjects, 0);
        assert.equal(quota.remaining, 1);
      },
    );

    await t.test(
      'cabinet view series cover exactly 14 UTC days and follow listing report access',
      async () => {
        const owner = await account();
        const id = await offer(owner, 'published', '20 days');
        await pool.query(
          `INSERT INTO analytics_events(schema_version,listing_id,event_key,day,kind)
           SELECT 1,$1,gen_random_uuid(),(now() AT TIME ZONE 'UTC')::date-days_ago,'view'
           FROM unnest(ARRAY[14,13,11,11,1,0,0,0,-1]) AS events(days_ago)`,
          [id],
        );
        const read = async () => {
          const [row] = await ok<(Offer & { views: number })[]>(
            request('/listings?q=' + id, owner),
          );
          assert.equal(row?.id, id);
          assert.equal(row.views, 7);
          return row.daily_views;
        };
        const daily = [1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3];
        assert.deepEqual(await read(), daily);
        const report = () => request('/analytics/listings/' + id, owner);
        await pool.query(
          "UPDATE users SET registration_approval_state='pending' WHERE id=$1",
          [owner.id],
        );
        assert.equal((await report()).status, 403);
        assert.equal(await read(), null);
        await pool.query(
          "UPDATE users SET role='agent',registration_approval_state='approved',phone_verified_at=NULL WHERE id=$1",
          [owner.id],
        );
        assert.equal((await report()).status, 200);
        assert.deepEqual(await read(), daily);
      },
    );

    await t.test(
      'public visits and phone reveals reach the cabinet, price editing preserves the term and deletion is retryable',
      async () => {
        const owner = await account(),
          stranger = await account();
        const listingId = await offer(owner, 'published', '2 days');
        const path = '/listings/' + listingId;
        const event = (kind: string, eventId = randomUUID()) =>
          request('/analytics/public-events', undefined, {
            schemaVersion: 1,
            listingId,
            kind,
            eventId,
          });
        const viewKey = randomUUID();
        await ok(event('view', viewKey));
        await ok(event('view', viewKey));
        assert.equal((await event('contact_reveal')).status, 404);
        assert.equal((await event('call_click')).status, 404);
        await pool.query("UPDATE users SET contact_mode='both' WHERE id=$1", [
          owner.id,
        ]);
        await pool.query(
          "WITH phone AS (INSERT INTO seller_contact_phones(user_id,slot,phone) VALUES($1,1,'+70000000105') RETURNING id) INSERT INTO listing_contact_phones(listing_id,seller_id,phone_id,position) SELECT $2,$1,id,1 FROM phone",
          [owner.id, listingId],
        );
        await ok(event('contact_reveal'));
        const callKey = randomUUID();
        await ok(event('call_click', callKey));
        await ok(event('call_click', callKey));
        const favoritePath = '/account/collections/favorite';
        await ok(request(favoritePath, stranger, { listingId }));
        await ok(request(favoritePath, stranger, { listingId }));
        await ok(
          request(
            favoritePath + '/' + listingId,
            stranger,
            undefined,
            undefined,
            'DELETE',
          ),
        );
        await ok(request(favoritePath, stranger, { listingId }));
        await ok(
          request('/account/inquiries/' + listingId, stranger, {
            body: 'Первый вопрос',
          }),
        );
        await ok(
          request('/account/inquiries/' + listingId, stranger, {
            body: 'Уточнение',
          }),
        );
        type CabinetActivity = Offer & {
          views: number;
          contact_reveals: number;
          recorded_views: number;
          lifetime_inquiries: number;
          favorites: number;
          recorded_favorite_additions: number;
          recorded_call_clicks: number;
        };
        const readActivity = () =>
          ok<CabinetActivity[]>(request('/listings?status=published', owner));
        const [row] = await readActivity();
        assert.equal(row!.views, 1);
        assert.deepEqual(row!.daily_views, [...Array(13).fill(0), 1]);
        assert.equal(row!.contact_reveals, 1);
        assert.equal(row!.recorded_views, 1);
        assert.equal(row!.lifetime_inquiries, 1);
        assert.equal(row!.favorites, 1);
        assert.equal(row!.recorded_favorite_additions, 2);
        assert.equal(row!.recorded_call_clicks, 1);
        const stats = await ok<{
          totals: { views: number; contactReveals: number };
        }>(request('/analytics/listings/' + listingId, owner));
        assert.equal(stats.totals.views, 1);
        assert.equal(stats.totals.contactReveals, 1);
        await pool.query(
          'DELETE FROM analytics_events WHERE event_key=ANY($1::uuid[])',
          [[viewKey, callKey]],
        );
        const [retained] = await readActivity();
        assert.equal(retained!.views, 0);
        assert.deepEqual(retained!.daily_views, Array(14).fill(0));
        assert.equal(retained!.recorded_views, 1);
        assert.equal(retained!.recorded_call_clicks, 1);
        const organization = randomUUID();
        await pool.query(
          "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Listing activity fixture','agency',$2)",
          [organization, owner.id],
        );
        await pool.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member')",
          [organization, owner.id, stranger.id],
        );
        await pool.query('UPDATE listings SET organization_id=$1 WHERE id=$2', [
          organization,
          listingId,
        ]);
        try {
          const [coworker] = await ok<CabinetActivity[]>(
            request('/listings?q=' + listingId, stranger),
          );
          assert.equal(coworker!.id, listingId);
          assert.equal(coworker!.daily_views, null);
          assert.equal(coworker!.recorded_views, null);
          assert.equal(coworker!.lifetime_inquiries, null);
          assert.equal(coworker!.recorded_favorite_additions, null);
          assert.equal(coworker!.recorded_call_clicks, null);
        } finally {
          await pool.query(
            'UPDATE listings SET organization_id=NULL WHERE id=$1',
            [listingId],
          );
          await pool.query('DELETE FROM memberships WHERE organization_id=$1', [
            organization,
          ]);
          await pool.query('DELETE FROM organizations WHERE id=$1', [
            organization,
          ]);
        }
        const body = { version: row!.version, price: 1200000 },
          key = randomUUID();
        assert.ok(
          [403, 404].includes(
            (
              await request(
                path + '/price',
                stranger,
                body,
                randomUUID(),
                'PATCH',
              )
            ).status,
          ),
        );
        const updated = await ok<Offer>(
          request(path + '/price', owner, body, key, 'PATCH'),
        );
        assert.equal(updated.status, 'published');
        assert.equal(updated.published_at, row!.published_at);
        assert.equal(updated.version, row!.version + 1);
        assert.equal(
          (await ok<Offer>(request(path + '/price', owner, body, key, 'PATCH')))
            .version,
          updated.version,
        );
        assert.equal(
          (await request(path + '/price', owner, body, randomUUID(), 'PATCH'))
            .status,
          409,
        );
        const removeKey = randomUUID(),
          remove = () =>
            request(
              path,
              owner,
              { version: updated.version },
              removeKey,
              'DELETE',
            );
        await ok(remove());
        await ok(remove());
        assert.equal((await request(path, owner)).status, 404);
        assert.equal((await request(path + '/public')).status, 404);
        assert.equal((await event('view')).status, 404);
        assert.deepEqual(await list(owner, 'archived'), []);
        assert.equal(
          (await ok<{ total: number }>(request('/listings/summary', owner)))
            .total,
          0,
        );
      },
    );

    await t.test(
      'approved email-verified agency reads scoped inventory and personal form summaries before phone verification',
      async () => {
        const agency = await account();
        const stranger = await account();
        const id = await offer(agency, 'draft');
        await offer(stranger, 'draft');
        const formId = randomUUID();
        await pool.query(
          `INSERT INTO listing_form_drafts(id,owner_id,form) VALUES ($1,$2,'{"deal":"sale"}'),(gen_random_uuid(),$3,'{"deal":"long_rent"}')`,
          [formId, agency.id, stranger.id],
        );
        await pool.query(
          "UPDATE users SET role='agency',registration_approval_state='approved',phone_verified_at=NULL WHERE id=$1",
          [agency.id],
        );
        assert.deepEqual(
          (await list(agency, 'draft')).map((row) => row.id),
          [id],
        );
        assert.equal((await list(agency, 'draft'))[0]?.daily_views, null);
        assert.deepEqual(await summary(agency), {
          total: 2,
          sale: 2,
          rent: 0,
          active: 0,
          drafts: 2,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        const page = await ok<{ items: { id: string }[] }>(
          request('/account/listing-drafts/page', agency),
        );
        assert.deepEqual(
          page.items.map((row) => row.id),
          [formId],
        );
        assert.equal(
          (await request('/account/listing-drafts/' + formId, agency)).status,
          403,
        );
        assert.equal(
          (
            await request(
              '/account/listing-drafts/' + formId,
              agency,
              { version: 1 },
              randomUUID(),
              'DELETE',
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await request(
              '/listings/' + id + '/price',
              agency,
              { version: 1, price: 1000 },
              randomUUID(),
              'PATCH',
            )
          ).status,
          403,
        );
        await pool.query("UPDATE users SET role='owner' WHERE id=$1", [
          agency.id,
        ]);
        assert.equal((await request('/listings/summary', agency)).status, 403);
        assert.equal(
          (await request('/account/listing-drafts/page', agency)).status,
          403,
        );
      },
    );

    await t.test(
      'cabinet counts include unfinished forms beyond a page, deduplicate linked drafts and respect seller scope',
      async () => {
        const owner = await account(),
          stranger = await account();
        for (const status of [
          'published',
          'paused',
          'archived',
          'processing',
          'moderation',
          'rejected',
          'sold',
          'rented',
        ]) {
          await offer(owner, status, status === 'published' ? '1 day' : null);
        }
        const draft = await offer(owner, 'draft');
        await pool.query(
          `INSERT INTO listing_form_drafts(id,owner_id,listing_id) VALUES(gen_random_uuid(),$1,$2)`,
          [owner.id, draft],
        );
        await pool.query(
          `INSERT INTO listing_form_drafts(id,owner_id,form)
         SELECT gen_random_uuid(),$1,'{"deal":"long_rent"}'::jsonb FROM generate_series(1,21)`,
          [owner.id],
        );
        await offer(stranger, 'published', '2 days');
        await offer(stranger, 'draft');
        assert.equal((await request('/listings/summary')).status, 401);
        assert.deepEqual(await summary(owner), {
          total: 30,
          sale: 8,
          rent: 22,
          active: 1,
          drafts: 22,
          removed: 1,
          archived: 1,
          needsAction: 1,
        });
        assert.deepEqual(await summary(stranger), {
          total: 2,
          sale: 2,
          rent: 0,
          active: 1,
          drafts: 1,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
      },
    );
  } finally {
    await app.close();
    await pool.end();
  }
});
