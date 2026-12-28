import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { hash, token, type Actor } from './common/security';
import { staffBearerHash } from './test-helpers/staff-session';
import { Audit } from './modules/audit/audit';
import { readLastPublicPriceSnapshot } from './modules/listings/public-price-history';
import {
  PublicationQuotas,
  type PublicationQuota,
} from './modules/listings/publication-quota';
import { listingSubscriptionConsentVersion } from './modules/product/subscription-contract';

type Account = { id: string; secret: string };
type Offer = { property: string; listing: string; caseId: string };

test(
  'owner publication quota enforces real HTTP and PostgreSQL transaction boundaries',
  { timeout: 90000 },
  async (t) => {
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
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    async function account(role = 'owner'): Promise<Account> {
      const id = randomUUID(),
        secret = token();
      await pool.query(
        "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at,contact_mode) VALUES($1,$2,'fixture','Quota fixture',$3,now(),now(),'messages')",
        [id, `${id}@example.test`, role],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
        [
          id,
          role === 'admin' ? staffBearerHash(secret) : hash(secret),
          hash(token()),
        ],
      );
      return { id, secret };
    }
    async function call(
      path: string,
      actor?: Account,
      method = 'GET',
      body?: unknown,
      key = randomUUID(),
    ) {
      return fetch(base + '/v1' + path, {
        method,
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          ...(actor ? { Authorization: 'Bearer ' + actor.secret } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    async function offer(
      actor: Account,
      status = 'moderation',
      property?: string,
    ): Promise<Offer> {
      const listing = randomUUID(),
        source = randomUUID(),
        caseId = randomUUID();
      if (!property) {
        property = randomUUID();
        const address = randomUUID();
        await pool.query(
          "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'Quota fixture','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
          [address],
        );
        await pool.query(
          'INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,\'apartment\',$3,\'{"area":55,"kitchen_area":10}\')',
          [property, actor.id, address],
        );
      }
      await pool.query(
        "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
        [source],
      );
      await pool.query(
        "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,title,price,status,description) VALUES($1,$2,$3,$4,'sale','Quota fixture',1000000,$5,'Publication quota test offer')",
        [listing, property, source, actor.id, status],
      );
      await pool.query(
        'INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants) SELECT $1,$2,\'photo\',\'quota-fixture-\' || n || \'.jpg\',\'image/jpeg\',\'ready\',\'{"small":{"key":"fixture","mime":"image/jpeg","width":800,"height":600}}\'::jsonb FROM generate_series(1,5) AS n',
        [listing, actor.id],
      );
      if (status === 'moderation')
        await pool.query(
          'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,1)',
          [caseId, listing],
        );
      return { property, listing, caseId };
    }
    async function seed(actor: Account, n: number) {
      const offers: Offer[] = [];
      for (let i = 0; i < n; i++) offers.push(await offer(actor, 'published'));
      return offers;
    }
    async function snapshot(actor: Account, n: number, used?: number) {
      const response = await call('/account/publication-quota', actor);
      assert.equal(response.status, 200);
      const { monthly, ...active } =
        (await response.json()) as PublicationQuota;
      assert.ok(monthly);
      assert.deepEqual(active, {
        applies: true,
        limit: 1,
        publishedObjects: n,
        remaining: Math.max(0, Math.min(1 - n, 3 - monthly.used)),
      });
      const moscow = new Date(Date.now() + 3 * 3600_000);
      const reset = new Date(
        Date.UTC(moscow.getUTCFullYear(), moscow.getUTCMonth() + 1, 1, -3),
      );
      assert.equal(monthly.resetsAt, reset.toISOString());
      assert.equal(monthly.limit, 3);
      assert.ok(Number.isSafeInteger(monthly.used) && monthly.used >= 0);
      assert.equal(monthly.remaining, Math.max(0, 3 - monthly.used));
      if (used !== undefined) assert.equal(monthly.used, used);
    }
    const admin = await account('admin');
    const approve = (item: Offer, key = randomUUID(), reviewer = admin) =>
      call(
        `/admin/moderation/${item.caseId}/decision`,
        reviewer,
        'POST',
        { decision: 'approve', reason: 'Quota acceptance review' },
        key,
      );
    async function state(item: Offer) {
      return (
        await pool.query(
          'SELECT l.status,l.version,c.state,c.reviewer_id,c.reason,c.resolved_at,(SELECT count(*)::int FROM listing_history h WHERE h.listing_id=l.id) AS history FROM listings l JOIN moderation_cases c ON c.listing_id=l.id WHERE c.id=$1',
          [item.caseId],
        )
      ).rows[0];
    }
    async function denied(item: Offer) {
      const before = await state(item),
        response = await approve(item);
      assert.equal(response.status, 409, await response.clone().text());
      const body = (await response.json()) as { code: string; message: string };
      assert.equal(body.code, 'OWNER_PUBLICATION_QUOTA_EXCEEDED');
      assert.match(body.message, /одно активное объявление/);
      assert.deepEqual(await state(item), before);
    }
    async function pause(actor: Account, item: Offer) {
      const row = (
        await pool.query('SELECT version FROM listings WHERE id=$1', [
          item.listing,
        ])
      ).rows[0];
      assert.equal(
        (
          await call(`/listings/${item.listing}/transitions`, actor, 'POST', {
            version: row.version,
            status: 'paused',
          })
        ).status,
        201,
      );
    }
    // Observe a real blocked database query, rather than relying on elapsed time.
    async function blocked(client: PoolClient, minimum = 1) {
      const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0]
        .pid;
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rows = await pool.query(
          `WITH RECURSIVE waiting(pid) AS (
             SELECT activity.pid FROM pg_stat_activity activity
             WHERE $1=ANY(pg_blocking_pids(activity.pid)) AND activity.state='active'
             UNION
             SELECT activity.pid FROM pg_stat_activity activity
             JOIN waiting blocker ON blocker.pid=ANY(pg_blocking_pids(activity.pid))
             WHERE activity.state='active'
           ) SELECT 1 FROM waiting`,
          [pid],
        );
        if ((rows.rowCount ?? 0) >= minimum) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail('Expected approval to wait for the held seller row lock');
    }
    try {
      await t.test(
        'a stale preference form cannot resume an unsubscribed public listing',
        async () => {
          const owner = await account();
          const buyer = await account('buyer');
          const other = await account('buyer');
          const { listing } = await offer(owner, 'published');
          const path = '/account/listing-subscriptions/' + listing;
          const preferences = {
            events: ['price_drop'],
            channels: ['in_app'],
            frequency: 'daily',
            consent: true,
          };
          const state = async () => (await call(path, buyer)).json();
          assert.deepEqual(await state(), { version: 0 });
          const creates = await Promise.all([
            call(path, buyer, 'POST', preferences),
            call(path, buyer, 'POST', { ...preferences, version: 0 }),
          ]);
          assert.deepEqual(creates.map((r) => r.status).sort(), [201, 409]);
          assert.deepEqual(await (await call(path, other)).json(), {
            version: 0,
          });
          assert.equal(
            (await call(path + '/disable', buyer, 'POST', { version: 1 }))
              .status,
            201,
          );
          for (const stale of [preferences, { ...preferences, version: 1 }])
            assert.equal((await call(path, buyer, 'POST', stale)).status, 409);
          assert.deepEqual(await state(), {
            version: 2,
            enabled: false,
            events: preferences.events,
            channels: preferences.channels,
            frequency: 'daily',
          });
          assert.equal(
            (await call(path, other, 'POST', { ...preferences, version: 2 }))
              .status,
            409,
          );
          const updates = await Promise.all(
            ['daily', 'immediate'].map((frequency) =>
              call(path, buyer, 'POST', {
                ...preferences,
                frequency,
                version: 2,
              }),
            ),
          );
          assert.deepEqual(updates.map((r) => r.status).sort(), [201, 409]);
          const latest = (await state()) as {
            version: number;
            enabled: boolean;
          };
          assert.equal(latest.version, 3);
          assert.equal(latest.enabled, true);
          assert.equal((await call(path)).status, 401);
        },
      );
      await t.test(
        'own snapshot counts all published listings and isolates sellers',
        async () => {
          const owner = await account(),
            stranger = await account();
          const [first] = await seed(owner, 4);
          await offer(owner, 'published', first!.property);
          for (const status of [
            'draft',
            'processing',
            'moderation',
            'paused',
            'archived',
            'sold',
            'rented',
            'rejected',
          ])
            await offer(owner, status);
          await seed(stranger, 7);
          await snapshot(owner, 5);
          await snapshot(stranger, 7);
          assert.equal((await call('/account/publication-quota')).status, 401);
          for (const role of [
            'buyer',
            'agent',
            'agency',
            'developer',
            'admin',
          ]) {
            const response = await call(
              '/account/publication-quota',
              await account(role),
            );
            assert.equal(response.status, 200);
            assert.deepEqual(await response.json(), {
              applies: false,
              limit: null,
              publishedObjects: null,
              remaining: null,
              monthly: null,
            });
          }
        },
      );
      await t.test(
        'first publishes; denied second stays pending and succeeds after release',
        async () => {
          const owner = await account();
          const sixth = await offer(owner),
            seventh = await offer(owner);
          assert.equal((await approve(sixth)).status, 201);
          await denied(seventh);
          await snapshot(owner, 1);
          await pause(owner, sixth);
          assert.equal((await approve(seventh)).status, 201);
          await snapshot(owner, 1);
        },
      );
      await t.test(
        'legacy excess listings stay published but same-property new offers are denied',
        async () => {
          const owner = await account(),
            previous = await seed(owner, 2);
          await denied(await offer(owner, 'moderation', previous[0]!.property));
          await snapshot(owner, 2);
          await pause(owner, previous[0]!);
          await denied(await offer(owner));
          await pause(owner, previous[1]!);
          assert.equal((await approve(await offer(owner))).status, 201);
          await snapshot(owner, 1);
        },
      );
      await t.test(
        'concurrent first and second approvals serialize including same Property',
        async () => {
          for (const shared of [false, true]) {
            const owner = await account(),
              first = await offer(owner),
              second = await offer(
                owner,
                'moderation',
                shared ? first.property : undefined,
              );
            const secondReviewer = await account('admin');
            const holder = await pool.connect();
            try {
              await holder.query('BEGIN');
              await holder.query(
                'SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',
                [owner.id],
              );
              // Distinct reviewer rows/sessions cannot serialize these requests.
              const results = Promise.all([
                approve(first),
                approve(second, randomUUID(), secondReviewer),
              ]);
              await blocked(holder, 2);
              await holder.query('COMMIT');
              const responses = await results;
              assert.deepEqual(
                responses.map((r) => r.status).sort(),
                [201, 409],
              );
              await snapshot(owner, 1);
              const losing = responses[0]!.status === 409 ? first : second;
              assert.deepEqual(await state(losing), {
                status: 'moderation',
                version: 1,
                state: 'pending',
                reviewer_id: null,
                reason: null,
                resolved_at: null,
                history: 0,
              });
            } finally {
              await holder.query('ROLLBACK');
              holder.release();
            }
          }
        },
      );
      await t.test(
        'current locked role, activation, contacts and registration defeat stale seller state',
        async () => {
          for (const mutation of [
            "role='buyer'",
            'active=false',
            'email_verified_at=NULL',
            'phone_verified_at=NULL',
            "registration_approval_state='pending'",
            "registration_approval_state='rejected'",
          ]) {
            const owner = await account(),
              pending = await offer(owner),
              before = await state(pending);
            const holder = await pool.connect();
            try {
              await holder.query('BEGIN');
              await holder.query(`UPDATE users SET ${mutation} WHERE id=$1`, [
                owner.id,
              ]);
              const result = approve(pending);
              await blocked(holder);
              await holder.query('COMMIT');
              const response = await result;
              assert.ok(
                [403, 409].includes(response.status),
                `${mutation}: ${response.status}`,
              );
              assert.deepEqual(await state(pending), before);
            } finally {
              await holder.query('ROLLBACK');
              holder.release();
            }
          }
          const agent = await account('agent');
          await seed(agent, 1);
          const pending = await offer(agent);
          await pool.query("UPDATE users SET role='owner' WHERE id=$1", [
            agent.id,
          ]);
          await denied(pending);
        },
      );
      await t.test(
        'organization and API source publications remain charged to original seller',
        async () => {
          const owner = await account(),
            colleague = await account(),
            organization = randomUUID();
          const existing = await seed(owner, 1);
          await seed(colleague, 0);
          await pool.query(
            "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Quota agency','agency',$2)",
            [organization, colleague.id],
          );
          for (const actor of [owner, colleague])
            await pool.query(
              "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
              [organization, actor.id],
            );
          for (const item of existing) {
            await pool.query(
              'UPDATE properties SET organization_id=$2 WHERE id=$1',
              [item.property, organization],
            );
            await pool.query(
              'UPDATE listings SET organization_id=$2 WHERE id=$1',
              [item.listing, organization],
            );
            await pool.query(
              "UPDATE listing_sources SET kind='api',organization_id=$2 WHERE id=(SELECT source_id FROM listings WHERE id=$1)",
              [item.listing, organization],
            );
          }
          await snapshot(owner, 1);
          await snapshot(colleague, 0);
          const pending = await offer(owner);
          await pool.query(
            'UPDATE properties SET organization_id=$2 WHERE id=$1',
            [pending.property, organization],
          );
          await pool.query(
            'UPDATE listings SET organization_id=$2 WHERE id=$1',
            [pending.listing, organization],
          );
          await pool.query(
            "UPDATE listing_sources SET kind='api',organization_id=$2 WHERE id=(SELECT source_id FROM listings WHERE id=$1)",
            [pending.listing, organization],
          );
          await denied(pending);
        },
      );
      await t.test(
        'republishing requires a free slot and terminal statuses release it',
        async () => {
          const owner = await account(),
            [item] = await seed(owner, 1);
          await pause(owner, item!);
          const replacement = await offer(owner);
          assert.equal((await approve(replacement)).status, 201);
          for (const [offset, status] of [
            'processing',
            'moderation',
          ].entries()) {
            assert.equal(
              (
                await call(
                  `/listings/${item!.listing}/transitions`,
                  owner,
                  'POST',
                  { version: 2 + offset, status },
                )
              ).status,
              201,
            );
          }
          const pending = (
            await pool.query(
              "SELECT id FROM moderation_cases WHERE listing_id=$1 AND state='pending'",
              [item!.listing],
            )
          ).rows[0];
          await denied({ ...item!, caseId: pending.id });
          for (const status of ['archived', 'sold', 'rented']) {
            const terminalOwner = await account(),
              [current] = await seed(terminalOwner, 1);
            if (status === 'rented')
              await pool.query(
                "UPDATE listings SET deal_type='long_rent' WHERE id=$1",
                [current!.listing],
              );
            assert.equal(
              (
                await call(
                  `/listings/${current!.listing}/transitions`,
                  terminalOwner,
                  'POST',
                  { version: 1, status },
                )
              ).status,
              201,
            );
            await snapshot(terminalOwner, 0);
          }
        },
      );
      await t.test(
        'agent to owner and owner to agent changes are read after seller mutex wait',
        async () => {
          for (const startingRole of ['owner', 'agent']) {
            const actor = await account(startingRole);
            await seed(actor, 1);
            const pending = await offer(actor);
            const holder = await pool.connect();
            try {
              await holder.query('BEGIN');
              await holder.query('UPDATE users SET role=$2 WHERE id=$1', [
                actor.id,
                startingRole === 'owner' ? 'agent' : 'owner',
              ]);
              const result = approve(pending);
              await blocked(holder);
              await holder.query('COMMIT');
              assert.equal(
                (await result).status,
                startingRole === 'owner' ? 201 : 409,
              );
            } finally {
              await holder.query('ROLLBACK');
              holder.release();
            }
          }
        },
      );
      await t.test(
        'idempotency replays do not republish after pause and mismatched payload stays generic conflict',
        async () => {
          const owner = await account();
          const pending = await offer(owner),
            key = randomUUID();
          assert.equal((await approve(pending, key)).status, 201);
          await pause(owner, pending);
          assert.equal((await approve(pending, key)).status, 201);
          assert.equal(
            (
              await pool.query('SELECT status FROM listings WHERE id=$1', [
                pending.listing,
              ])
            ).rows[0].status,
            'paused',
          );
          assert.equal(
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM listing_history WHERE listing_id=$1 AND event='moderation.decided'",
                [pending.listing],
              )
            ).rows[0].n,
            1,
          );
          const response = await call(
            `/admin/moderation/${pending.caseId}/decision`,
            admin,
            'POST',
            { decision: 'reject', reason: 'Different decision payload' },
            key,
          );
          assert.equal(response.status, 409);
          assert.notEqual(
            ((await response.json()) as { code?: string }).code,
            'OWNER_PUBLICATION_QUOTA_EXCEEDED',
          );
        },
      );
      await t.test(
        'seller foreign key KEY SHARE is compatible with publication mutex',
        async () => {
          const owner = await account(),
            pending = await offer(owner),
            holder = await pool.connect();
          try {
            await holder.query('BEGIN');
            await holder.query("SET LOCAL lock_timeout='2s'");
            await holder.query(
              "INSERT INTO audit_events(actor_id,action,entity_type,entity_id,data) VALUES($1,'quota.fixture','user',$2,'{}')",
              [owner.id, owner.id],
            );
            // FK insertion retains KEY SHARE until rollback; approval must complete while it is held.
            assert.equal((await approve(pending)).status, 201);
          } finally {
            await holder.query('ROLLBACK');
            holder.release();
          }
        },
      );
      await t.test(
        'same Property is counted independently for each original seller',
        async () => {
          const first = await account(),
            second = await account(),
            organization = randomUUID();
          const [shared] = await seed(first, 1);
          await pool.query(
            "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Shared property agency','agency',$2)",
            [organization, first.id],
          );
          for (const actor of [first, second])
            await pool.query(
              "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
              [organization, actor.id],
            );
          await pool.query(
            'UPDATE properties SET organization_id=$2 WHERE id=$1',
            [shared!.property, organization],
          );
          const pending = await offer(second, 'moderation', shared!.property);
          assert.equal((await approve(pending)).status, 201);
          await snapshot(first, 1);
          await snapshot(second, 1);
          await pause(first, shared!);
          await snapshot(first, 0);
          await snapshot(second, 1);
        },
      );
      await t.test(
        'active paid Standard ranking promotion cannot raise publication quota',
        async () => {
          const owner = await account();
          await seed(owner, 1);
          const pending = await offer(owner);
          const product = randomUUID(),
            payment = randomUUID();
          // Synthetic captured payment/promotion state isolates publication policy; no provider flow is exercised.
          await pool.query(
            "INSERT INTO commerce_promotion_products(id,code,kind,version,price_minor,currency,duration_hours,priority,enabled) VALUES($1,$2,'standard',1,10000,'RUB',24,1,true)",
            [product, randomUUID()],
          );
          await pool.query(
            "INSERT INTO commerce_payment_orders(id,account_id,provider,reference,idempotency_key,amount_minor,currency,state) VALUES($1,$2,'quota-fixture',$3,$4,10000,'RUB','captured')",
            [payment, owner.id, randomUUID(), randomUUID()],
          );
          await pool.query(
            "INSERT INTO commerce_promotion_activations(account_id,listing_id,promotion_product_id,payment_order_id,starts_at,ends_at,status) VALUES($1,$2,$3,$4,now()-interval '1 minute',now()+interval '1 day','active')",
            [owner.id, pending.listing, product, payment],
          );
          await denied(pending);
          await snapshot(owner, 1);
        },
      );
      await t.test(
        'active capacity blocks new listings but preserves existing drafts and idempotent retries',
        async () => {
          const owner = await account();
          const propertyFixture = await offer(owner, 'draft');
          await pool.query(
            'UPDATE properties SET attributes=attributes || $2::jsonb WHERE id=$1',
            [propertyFixture.property, { rooms: 2, floor: 3, floors: 9 }],
          );
          const body = {
            propertyId: propertyFixture.property,
            dealType: 'sale',
            terms: { saleType: 'direct' },
            title: 'Draft at full capacity',
            description: 'Publication quota test offer',
            price: 1000000,
          };
          const key = randomUUID();
          const response = await call('/listings', owner, 'POST', body, key);
          assert.equal(response.status, 201);
          await seed(owner, 1);
          await snapshot(owner, 1);
          const retry = await call('/listings', owner, 'POST', body, key);
          assert.equal(retry.status, 201);
          assert.deepEqual(await retry.json(), await response.clone().json());
          const deniedCreation = await call('/listings', owner, 'POST', body);
          assert.equal(deniedCreation.status, 409);
          assert.equal(
            ((await deniedCreation.json()) as { code: string }).code,
            'OWNER_PUBLICATION_QUOTA_EXCEEDED',
          );
          const draft = (await response.json()) as {
            id: string;
            status: string;
            version: number;
          };
          assert.equal(draft.status, 'draft');
          await pool.query(
            'INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants) SELECT $1,$2,\'photo\',\'quota-draft-\' || n || \'.jpg\',\'image/jpeg\',\'ready\',\'{"small":{"key":"fixture","mime":"image/jpeg","width":800,"height":600}}\'::jsonb FROM generate_series(1,5) AS n',
            [draft.id, owner.id],
          );
          for (const [offset, status] of [
            'processing',
            'moderation',
          ].entries()) {
            assert.equal(
              (
                await call(`/listings/${draft.id}/transitions`, owner, 'POST', {
                  version: draft.version + offset,
                  status,
                })
              ).status,
              201,
            );
            await snapshot(owner, 1);
          }
          const current = (
            await pool.query(
              "SELECT id FROM moderation_cases WHERE listing_id=$1 AND state='pending'",
              [draft.id],
            )
          ).rows[0];
          assert.ok(current);
          await denied({
            property: propertyFixture.property,
            listing: draft.id,
            caseId: current.id,
          });
        },
      );
      await t.test(
        'creation reads the committed publication after waiting for the seller lock',
        async () => {
          const owner = await account();
          const item = await offer(owner, 'paused');
          const holder = await pool.connect();
          try {
            await holder.query('BEGIN');
            await holder.query(
              'SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',
              [owner.id],
            );
            await holder.query(
              "UPDATE listings SET status='published',published_at=now() WHERE id=$1",
              [item.listing],
            );
            const result = call('/listings', owner, 'POST', {
              propertyId: item.property,
              dealType: 'sale',
            });
            await blocked(holder);
            await holder.query('COMMIT');
            const response = await result;
            assert.equal(response.status, 409);
            assert.equal(
              ((await response.json()) as { code: string }).code,
              'OWNER_PUBLICATION_QUOTA_EXCEEDED',
            );
            const { rows } = await pool.query(
              'SELECT id FROM listings WHERE seller_id=$1',
              [owner.id],
            );
            assert.deepEqual(rows, [{ id: item.listing }]);
          } finally {
            await holder.query('ROLLBACK');
            holder.release();
          }
        },
      );
      await t.test(
        'three real publications exhaust monthly limit even after pause; replay consumes no extra',
        async () => {
          const owner = await account();
          await snapshot(owner, 0, 0);
          for (let index = 0; index < 3; index++) {
            const item = await offer(owner),
              key = randomUUID();
            assert.equal((await approve(item, key)).status, 201);
            await snapshot(owner, 1, index + 1);
            await pause(owner, item);
            assert.equal((await approve(item, key)).status, 201);
            await snapshot(owner, 0, index + 1);
          }
          const fourth = await offer(owner),
            before = await state(fourth);
          const creation = await call('/listings', owner, 'POST', {
            propertyId: fourth.property,
            dealType: 'sale',
            terms: { saleType: 'direct' },
            price: 1000000,
          });
          assert.equal(creation.status, 409);
          assert.equal(
            ((await creation.json()) as { code: string }).code,
            'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
          );
          const response = await approve(fourth);
          assert.equal(response.status, 409);
          assert.equal(
            ((await response.json()) as { code: string }).code,
            'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
          );
          assert.deepEqual(await state(fourth), before);
          await snapshot(owner, 0, 3);
        },
      );
      await t.test(
        'cabinet counts only its owner’s publication transitions in the current Moscow month',
        async () => {
          const owner = await account(),
            other = await account();
          const item = await offer(owner),
            foreign = await offer(other);
          const now = new Date(Date.now() + 3 * 3600_000);
          const start = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            1,
            -3,
          );
          const end = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() + 1,
            1,
            -3,
          );
          for (const [listing, actor, before, at] of [
            [item.listing, owner.id, 'moderation', start - 1],
            [item.listing, owner.id, 'moderation', start],
            [item.listing, owner.id, 'published', start],
            [foreign.listing, other.id, 'moderation', start],
            [item.listing, owner.id, 'moderation', end],
          ] as const) {
            await pool.query(
              `INSERT INTO listing_history(listing_id,actor_id,event,before_data,after_data,created_at)
              VALUES($1,$2,'moderation.decided',jsonb_build_object('status',$3::text),'{"status":"published"}',$4)`,
              [listing, actor, before, new Date(at)],
            );
          }
          await snapshot(owner, 0, 1);
          await snapshot(other, 0, 1);
        },
      );
      await t.test(
        'republication of the same paused listing counts each genuine approval',
        async () => {
          const owner = await account(),
            item = await offer(owner);
          assert.equal((await approve(item)).status, 201);
          for (let cycle = 0; cycle < 3; cycle++) {
            await pause(owner, item);
            let version = (
              await pool.query('SELECT version FROM listings WHERE id=$1', [
                item.listing,
              ])
            ).rows[0].version;
            for (const status of ['processing', 'moderation'])
              assert.equal(
                (
                  await call(
                    `/listings/${item.listing}/transitions`,
                    owner,
                    'POST',
                    { version: version++, status },
                  )
                ).status,
                201,
              );
            const pending = (
              await pool.query(
                "SELECT id FROM moderation_cases WHERE listing_id=$1 AND state='pending'",
                [item.listing],
              )
            ).rows[0];
            const response = await approve({ ...item, caseId: pending.id });
            assert.equal(response.status, cycle < 2 ? 201 : 409);
            if (cycle === 2)
              assert.equal(
                ((await response.json()) as { code: string }).code,
                'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
              );
          }
        },
      );
      await t.test(
        'HTTP approval uses a post-mutex timestamp for publication and monthly history',
        async () => {
          const owner = await account();
          const pending = await offer(owner);
          const holder = await pool.connect();
          try {
            await holder.query('BEGIN');
            await holder.query(
              'SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',
              [owner.id],
            );
            const response = approve(pending);
            await blocked(holder);
            const releaseClock = (
              await holder.query('SELECT clock_timestamp()::text AS instant')
            ).rows[0].instant;
            await holder.query('COMMIT');
            assert.equal((await response).status, 201);
            const evidence = (
              await pool.query(
                `SELECT l.published_at >= date_trunc('milliseconds', $2::timestamptz) AS after_release,
                 h.created_at=l.published_at AS shared_decision_clock
               FROM listings l JOIN listing_history h ON h.listing_id=l.id
               WHERE l.id=$1 AND h.event='moderation.decided' AND h.after_data->>'status'='published'`,
                [pending.listing, releaseClock],
              )
            ).rows;
            assert.equal(evidence.length, 1);
            assert.equal(evidence[0].after_release, true);
            assert.equal(evidence[0].shared_decision_clock, true);
          } finally {
            await holder.query('ROLLBACK');
            holder.release();
          }
        },
      );
      await t.test(
        'real PostgreSQL month counting uses Moscow bounds and ignores unrelated history',
        async () => {
          const quotas = app.get(PublicationQuotas);
          for (const [instant, deniedMonthly] of [
            ['2030-01-31T20:59:59.999Z', true],
            ['2030-01-31T21:00:00.000Z', false],
          ] as const) {
            const owner = await account(),
              historical = await offer(owner, 'paused'),
              pending = await offer(owner);
            for (let index = 0; index < 3; index++)
              await pool.query(
                'INSERT INTO listing_history(listing_id,actor_id,event,before_data,after_data,created_at) VALUES($1,$2,\'moderation.decided\',\'{"status":"moderation"}\',\'{"status":"published"}\',$3)',
                [historical.listing, owner.id, '2030-01-31T20:59:59.998Z'],
              );
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              const seller = await quotas.lockSeller(client, owner.id);
              if (deniedMonthly)
                await assert.rejects(
                  quotas.assertCapacity(
                    client,
                    seller,
                    pending.listing,
                    new Date(instant),
                  ),
                  (error: unknown) =>
                    (error as { getResponse(): { code: string } }).getResponse()
                      .code === 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
                );
              else
                await quotas.assertCapacity(
                  client,
                  seller,
                  pending.listing,
                  new Date(instant),
                );
            } finally {
              await client.query('ROLLBACK');
              client.release();
            }
          }
        },
      );
      await t.test(
        'own service rejects stale authenticated account snapshots',
        async () => {
          const owner = await account();
          await seed(owner, 2);
          const stale: Actor = {
            id: owner.id,
            role: 'owner',
            session_id: randomUUID(),
            email_verified_at: new Date().toISOString(),
            phone_verified_at: new Date().toISOString(),
            registration_approval_state: 'approved',
          };
          const quotas = app.get(PublicationQuotas);
          await pool.query("UPDATE users SET role='agent' WHERE id=$1", [
            owner.id,
          ]);
          assert.deepEqual(await quotas.own(stale), {
            applies: false,
            limit: null,
            publishedObjects: null,
            remaining: null,
            monthly: null,
          });
          await pool.query(
            "UPDATE users SET registration_approval_state='rejected' WHERE id=$1",
            [owner.id],
          );
          await assert.rejects(quotas.own(stale), { status: 403 });
          await pool.query(
            "UPDATE users SET registration_approval_state='approved',active=false WHERE id=$1",
            [owner.id],
          );
          await assert.rejects(quotas.own(stale), { status: 401 });
        },
      );
      await t.test(
        'fresh own status denies pending, rejected and inactive accounts',
        async () => {
          for (const mutation of [
            "registration_approval_state='pending'",
            "registration_approval_state='rejected'",
            'active=false',
          ]) {
            const owner = await account();
            await pool.query(`UPDATE users SET ${mutation} WHERE id=$1`, [
              owner.id,
            ]);
            assert.ok(
              [401, 403].includes(
                (await call('/account/publication-quota', owner)).status,
              ),
            );
          }
        },
      );
      await t.test(
        'Publication queue rolls back after its insert and supports the same-key retry',
        async () => {
          const agent = await account('agent'),
            recipient = await account('buyer');
          const item = await offer(agent),
            key = randomUUID();
          await pool.query(
            `INSERT INTO listing_subscriptions(user_id,listing_id,events,channels,frequency,consent_version)
          VALUES($1,$2,ARRAY['availability','price_drop'],ARRAY['email'],'immediate',$3)`,
            [recipient.id, item.listing, listingSubscriptionConsentVersion],
          );
          // This trigger runs after the complete work callback, including enqueue and history.
          await pool.query(`CREATE FUNCTION test_publication_queue_rollback() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN IF NEW.key = '${key}' THEN RAISE EXCEPTION 'Acceptance post-enqueue rollback'; END IF; RETURN NEW; END $$`);
          await pool.query(
            'CREATE TRIGGER test_publication_queue_rollback BEFORE INSERT ON idempotency_records FOR EACH ROW EXECUTE FUNCTION test_publication_queue_rollback()',
          );
          try {
            assert.equal((await approve(item, key)).status, 500);
            assert.equal((await state(item)).status, 'moderation');
            assert.equal((await state(item)).history, 0);
            assert.equal(
              await readLastPublicPriceSnapshot(pool, item.listing),
              null,
            );
            assert.equal(
              Number(
                (
                  await pool.query(
                    "SELECT count(*) FROM notification_deliveries WHERE payload->>'listingId'=$1",
                    [item.listing],
                  )
                ).rows[0].count,
              ),
              0,
            );
          } finally {
            await pool.query(
              'DROP TRIGGER test_publication_queue_rollback ON idempotency_records',
            );
            await pool.query('DROP FUNCTION test_publication_queue_rollback()');
          }
          assert.equal((await approve(item, key)).status, 201);
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM notification_deliveries WHERE payload->>'listingId'=$1",
                  [item.listing],
                )
              ).rows[0].count,
            ),
            1,
          );
        },
      );
      await t.test(
        'Legacy and corrupt latest price baselines produce availability only on approval',
        async () => {
          for (const corrupt of [false, true]) {
            const agent = await account('agent'),
              recipient = await account('buyer');
            const item = await offer(agent);
            const snapshot = {
              schemaVersion: 1,
              price: '2000000.00',
              currency: 'RUB',
              listingVersion: 1,
              capturedAt: new Date().toISOString(),
            };
            if (corrupt)
              await pool.query(
                `INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,'moderation.decided',$3::jsonb)`,
                [
                  item.listing,
                  admin.id,
                  JSON.stringify({
                    status: 'published',
                    publicPriceSnapshot: snapshot,
                  }),
                ],
              );
            await pool.query(
              `INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,'moderation.decided',$3::jsonb)`,
              [
                item.listing,
                admin.id,
                JSON.stringify(
                  corrupt
                    ? {
                        status: 'published',
                        publicPriceSnapshot: { ...snapshot, schemaVersion: 99 },
                      }
                    : { status: 'published' },
                ),
              ],
            );
            await pool.query(
              `INSERT INTO listing_subscriptions(user_id,listing_id,events,channels,frequency,consent_version)
            VALUES($1,$2,ARRAY['availability','price_drop'],ARRAY['email'],'immediate',$3)`,
              [recipient.id, item.listing, listingSubscriptionConsentVersion],
            );
            assert.equal((await approve(item)).status, 201);
            const queued = (
              await pool.query(
                "SELECT payload FROM notification_deliveries WHERE payload->>'listingId'=$1",
                [item.listing],
              )
            ).rows;
            assert.equal(queued.length, 1);
            assert.deepEqual(queued[0].payload.event, {
              kind: 'availability',
              available: true,
            });
            assert.equal(
              (await readLastPublicPriceSnapshot(pool, item.listing))?.price,
              '1000000.00',
            );
          }
        },
      );
      await t.test(
        'High numeric public prices remain publishable with availability-only notifications',
        async () => {
          const agent = await account('agent'),
            recipient = await account('buyer');
          const item = await offer(agent);
          await pool.query(
            "UPDATE listings SET price='99999999999998.99' WHERE id=$1",
            [item.listing],
          );
          await pool.query(
            `INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,'moderation.decided',$3::jsonb)`,
            [
              item.listing,
              admin.id,
              JSON.stringify({
                status: 'published',
                publicPriceSnapshot: {
                  schemaVersion: 1,
                  price: '99999999999999.99',
                  currency: 'RUB',
                  listingVersion: 1,
                  capturedAt: new Date().toISOString(),
                },
              }),
            ],
          );
          await pool.query(
            `INSERT INTO listing_subscriptions(user_id,listing_id,events,channels,frequency,consent_version)
          VALUES($1,$2,ARRAY['availability','price_drop'],ARRAY['email'],'immediate',$3)`,
            [recipient.id, item.listing, listingSubscriptionConsentVersion],
          );
          assert.equal((await approve(item)).status, 201);
          assert.equal(
            (await readLastPublicPriceSnapshot(pool, item.listing))?.price,
            '99999999999998.99',
          );
          const queued = (
            await pool.query(
              "SELECT payload FROM notification_deliveries WHERE payload->>'listingId'=$1",
              [item.listing],
            )
          ).rows;
          assert.equal(queued.length, 1);
          assert.deepEqual(queued[0].payload.event, {
            kind: 'availability',
            available: true,
          });
        },
      );
      await t.test(
        'Public price capture is transactional, replay-safe and ignores hidden edits',
        async () => {
          const agent = await account('agent');
          const item = await offer(agent);
          const recipient = await account('buyer');
          await pool.query(
            `INSERT INTO listing_subscriptions(user_id,listing_id,events,channels,frequency,consent_version)
             VALUES($1,$2,ARRAY['availability','price_drop'],ARRAY['email'],'immediate',$3)`,
            [recipient.id, item.listing, listingSubscriptionConsentVersion],
          );
          const queued = async () =>
            (
              await pool.query(
                `SELECT kind,dedupe_key,payload FROM notification_deliveries
             WHERE user_id=$1 AND payload->>'listingId'=$2 ORDER BY (payload->>'listingVersion')::integer,kind`,
                [recipient.id, item.listing],
              )
            ).rows;
          const audit = app.get(Audit);
          const originalHistory = audit.history.bind(audit);
          // Fault after the actual history insert proves capture and approval roll back together.
          audit.history = async (...args: Parameters<Audit['history']>) => {
            await originalHistory(...args);
            if (args[2] === item.listing && args[3] === 'moderation.decided')
              throw new Error('Test rollback after snapshot insert');
          };
          const key = randomUUID();
          try {
            assert.equal((await approve(item, key)).status, 500);
            assert.equal((await state(item)).status, 'moderation');
            assert.equal(
              await readLastPublicPriceSnapshot(pool, item.listing),
              null,
            );
            assert.equal((await state(item)).history, 0);
            assert.deepEqual(await queued(), []);
          } finally {
            audit.history = originalHistory;
          }
          assert.equal((await approve(item, key)).status, 201);
          const first = await readLastPublicPriceSnapshot(pool, item.listing);
          assert.ok(first);
          assert.equal(first.price, '1000000.00');
          assert.equal(first.listingVersion, 2);
          assert.equal(first.currency, 'RUB');
          const publication = (
            await pool.query('SELECT published_at FROM listings WHERE id=$1', [
              item.listing,
            ])
          ).rows[0];
          assert.equal(
            first.capturedAt,
            (publication.published_at as Date).toISOString(),
          );
          assert.equal((await approve(item, key)).status, 201);
          assert.deepEqual(
            await readLastPublicPriceSnapshot(pool, item.listing),
            first,
          );
          assert.equal((await state(item)).history, 1);
          assert.equal((await queued()).length, 1);
          assert.deepEqual((await queued())[0].payload.event, {
            kind: 'availability',
            available: true,
          });
          assert.equal(
            (await queued())[0].payload.listingVersion,
            first.listingVersion,
          );

          await pause(agent, item);
          assert.equal((await queued()).length, 2);
          assert.deepEqual((await queued())[1].payload.event, {
            kind: 'availability',
            available: false,
          });
          const pausedVersion = (
            await pool.query('SELECT version FROM listings WHERE id=$1', [
              item.listing,
            ])
          ).rows[0].version;
          assert.equal(
            (await queued())[1].payload.listingVersion,
            pausedVersion,
          );
          const version = (
            await pool.query('SELECT version FROM listings WHERE id=$1', [
              item.listing,
            ])
          ).rows[0].version;
          assert.equal(
            (
              await call(`/listings/${item.listing}`, agent, 'PATCH', {
                version,
                price: 900000,
              })
            ).status,
            200,
          );
          assert.deepEqual(
            await readLastPublicPriceSnapshot(pool, item.listing),
            first,
          );
          for (const status of ['processing', 'moderation']) {
            const current = (
              await pool.query('SELECT version FROM listings WHERE id=$1', [
                item.listing,
              ])
            ).rows[0].version;
            assert.equal(
              (
                await call(
                  `/listings/${item.listing}/transitions`,
                  agent,
                  'POST',
                  { version: current, status },
                )
              ).status,
              201,
            );
          }
          item.caseId = (
            await pool.query(
              "SELECT id FROM moderation_cases WHERE listing_id=$1 AND state='pending'",
              [item.listing],
            )
          ).rows[0].id;
          const results = await Promise.all([approve(item), approve(item)]);
          assert.deepEqual(
            results.map((result) => result.status).sort(),
            [201, 409],
          );
          const latest = await readLastPublicPriceSnapshot(pool, item.listing);
          assert.ok(latest);
          assert.equal(latest.price, '900000.00');
          assert.equal(latest.listingVersion, first.listingVersion + 5);
          const republish = (await queued()).filter(
            (row) => row.payload.listingVersion === latest.listingVersion,
          );
          assert.equal(republish.length, 2);
          assert.deepEqual(
            republish.find(
              (row) => row.kind === 'subscription.listing.price_drop',
            )?.payload.event,
            {
              kind: 'price_drop',
              previousPriceMinor: 100000000,
              priceMinor: 90000000,
            },
          );
          assert.equal((await queued()).length, 4);
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM listing_history WHERE listing_id=$1 AND after_data ? 'publicPriceSnapshot'",
                  [item.listing],
                )
              ).rows[0].count,
            ),
            2,
          );

          const rejected = await offer(agent);
          assert.equal(
            (
              await call(
                `/admin/moderation/${rejected.caseId}/decision`,
                admin,
                'POST',
                { decision: 'reject', reason: 'Rejected fixture' },
              )
            ).status,
            201,
          );
          assert.equal(
            await readLastPublicPriceSnapshot(pool, rejected.listing),
            null,
          );
          // No backfill: preexisting published rows and unmarked history are not evidence.
          const legacy = await offer(agent, 'published');
          await pool.query(
            'INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,\'moderation.decided\',\'{"status":"published"}\')',
            [legacy.listing, admin.id],
          );
          assert.equal(
            await readLastPublicPriceSnapshot(pool, legacy.listing),
            null,
          );
          // Latest marked corruption shadows the older valid capture, including bad outer status.
          await pool.query(
            "INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,'moderation.decided',$3::jsonb)",
            [
              item.listing,
              admin.id,
              JSON.stringify({ status: 'paused', publicPriceSnapshot: latest }),
            ],
          );
          assert.equal(
            await readLastPublicPriceSnapshot(pool, item.listing),
            null,
          );
        },
      );
    } finally {
      await app.close();
      await pool.end();
    }
  },
);
