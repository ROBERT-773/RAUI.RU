import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { hash, token } from './common/security';
import {
  freshStaffBearer,
  staffBearerHash,
} from './test-helpers/staff-session';
import { ObjectStorage } from './modules/media/storage';
import { Trust } from './modules/trust/trust';
import { RULE_VERSION } from './modules/ai/contracts';
type Account = { id: string; secret: string };
type Offer = { property: string; listing: string; caseId: string };

test(
  'specialist scopes isolate review data and prevent partial publication',
  { timeout: 90000 },
  async (t) => {
    assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    t.after(() => pool.end());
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
    const storage = app.get(ObjectStorage);
    const imageKey = 'scope-fixture/' + randomUUID() + '.jpg';
    t.after(async () => {
      try {
        await storage.delete(imageKey);
      } finally {
        await app.close();
      }
    });
    await storage.put(imageKey, Buffer.from('scope fixture'), 'image/jpeg');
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
          "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'Private address','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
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
        "INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants) SELECT $1,$2,'photo',$3::text || n || '.jpg','image/jpeg','ready',$4 FROM generate_series(1,5) AS n",
        [
          listing,
          actor.id,
          listing,
          { small: { key: imageKey, mime: 'image/jpeg' } },
        ],
      );
      if (status === 'moderation')
        await pool.query(
          'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,1)',
          [caseId, listing],
        );
      return { property, listing, caseId };
    }
    const admin = await account('admin'),
      seller = await account(),
      photo = await account(),
      text = await account(),
      agent = await account();
    const permissions = (u: Account) => '/admin/users/' + u.id + '/permissions';
    const reason = 'Проверка прав модератора';
    const assign = (
      u: Account,
      rights: string[],
      revokeLegacyModeration = false,
    ) =>
      call(permissions(u), admin, 'PATCH', {
        rights,
        reason,
        revokeLegacyModeration,
      });
    const queue = '/admin/moderation';
    const list = async (u: Account, query = '') => {
      const res = await call(queue + query, u);
      assert.equal(res.status, 200);
      return (await res.json()) as {
        id: string;
        title: string;
        reviewScope: string;
      }[];
    };
    await t.test(
      'batch mode preserves independent grants and logs the intent',
      async () => {
        assert.equal((await assign(admin, ['support.chat'])).status, 403);
        assert.equal((await assign(agent, ['admin'])).status, 400);
        assert.equal(
          (await assign(agent, ['moderation.photo', 'moderation.photo']))
            .status,
          400,
        );
        assert.equal(
          (
            await call(permissions(agent), admin, 'PATCH', {
              rights: ['support.chat'],
              reason: ' ',
            })
          ).status,
          400,
        );
        for (const permission of [
          'registration.read',
          'moderation.read',
          'moderation.decide',
        ]) {
          assert.equal(
            (
              await call(permissions(agent), admin, 'PATCH', {
                permission,
                granted: true,
                reason,
              })
            ).status,
            200,
          );
        }
        assert.equal((await call(queue, agent)).status, 403);
        agent.secret = await freshStaffBearer(pool, agent.id);
        assert.equal((await call(queue, agent)).status, 200);
        const combined = await assign(agent, ['support.chat']);
        assert.deepEqual(await combined.json(), {
          userId: agent.id,
          permissions: [
            'moderation.decide',
            'moderation.read',
            'registration.read',
            'support.chat',
          ],
        });
        const result = await assign(agent, ['support.complaints'], true);
        assert.deepEqual(await result.json(), {
          userId: agent.id,
          permissions: ['registration.read', 'support.complaints'],
        });
        const audit = await pool.query(
          "SELECT data FROM audit_events WHERE action='admin.staff.permission.changed' AND entity_id=$1 AND actor_id=$2 ORDER BY id DESC LIMIT 1",
          [agent.id, admin.id],
        );
        assert.deepEqual(audit.rows[0].data, {
          rights: ['support.complaints'],
          reason,
          revokeLegacyModeration: true,
        });
        assert.equal((await call(queue, agent)).status, 403);
        for (const grant of [
          'support.chat',
          'support.complaints',
          'moderation.photo',
          'moderation.text',
        ]) {
          const u = grant === 'moderation.text' ? text : photo;
          assert.equal((await assign(u, [grant])).status, 200);
          if (grant === 'support.chat' || grant === 'moderation.text') {
            assert.equal(
              (await call('/auth/staff-totp/status', u)).status,
              403,
            );
            u.secret = await freshStaffBearer(pool, u.id);
          }
          const me = (await (await call('/auth/me', u)).json()) as {
            staffReadPermissions: string[];
          };
          assert.deepEqual(me.staffReadPermissions, [grant]);
          assert.equal((await call('/auth/staff-totp/status', u)).status, 200);
          assert.equal(
            (await call('/admin/support', u)).status,
            grant.startsWith('support.') ? 200 : 403,
          );
          assert.equal(
            (await call(queue, u)).status,
            grant.startsWith('moderation.') ? 200 : 403,
          );
          for (const path of [
            '/admin/users',
            '/admin/audit',
            '/admin/message-reports',
            '/admin/overview',
          ])
            assert.equal((await call(path, u)).status, 403, path);
        }
        const found = await call(
          '/admin/users?staff=true&email=' +
            encodeURIComponent(photo.id + '@example.test'),
          admin,
        );
        const rows = (await found.json()) as {
          id: string;
          permissions: string[];
        }[];
        assert.equal(rows.length, 1);
        assert.equal(rows[0]!.id, photo.id);
        assert.deepEqual(rows[0]!.permissions, ['moderation.photo']);
      },
    );
    const entry = await offer(seller);
    const media = await pool.query(
      'SELECT id FROM media WHERE listing_id=$1 LIMIT 1',
      [entry.listing],
    );
    const path = queue + '/' + entry.caseId;
    const image = path + '/media/' + String(media.rows[0].id) + '/small';
    const decision = (user: Account, choice = 'approve', key = randomUUID()) =>
      call(path + '/decision', user, 'POST', { decision: choice, reason }, key);

    await t.test(
      'only authorized material can be searched, read and reviewed',
      async () => {
        const rows = await list(photo);
        assert.equal(rows.length, 1);
        assert.equal(rows[0]!.title, '');
        assert.equal(rows[0]!.reviewScope, 'photo');
        assert.deepEqual(await list(photo, '?q=Quota'), []);
        assert.deepEqual(await list(text, '?q=Private'), []);
        const materials = async (user: Account) => {
          const response = await call(path + '/materials', user);
          assert.equal(response.status, 200);
          return (await response.json()) as {
            listing: { title: string; description: string; price?: number };
            findings?: unknown[];
            property: { address: string };
            media: unknown[];
            canDecide: boolean;
          };
        };
        const snapshot = await app.get(Trust).snapshot(entry.listing);
        const flag = { code: 'person', severity: 'review', confidence: 0.96 };
        const contacts = {
          code: 'contacts_in_description',
          severity: 'review',
          confidence: 0.87,
        };
        const score = async (digest: string, findings: unknown[]) =>
          pool.query(
            'INSERT INTO trust_assessments(listing_id,listing_version,fact_hash,rule_version,findings) VALUES($1,$2,$3,$4,$5)',
            [
              entry.listing,
              snapshot.version,
              digest,
              RULE_VERSION,
              JSON.stringify(findings),
            ],
          );
        await score('0'.repeat(64), [flag]);
        assert.equal((await materials(photo)).findings, undefined);
        await score(snapshot.factHash, [
          { ...flag, detail: 'not-for-display' },
          contacts,
          { ...flag, confidence: 1.9 },
          { ...flag, code: 'unrecognized' },
        ]);
        const images = await materials(photo),
          description = await materials(text);
        assert.deepEqual(images.findings, [flag]);
        assert.deepEqual(description.findings, [contacts]);
        assert.deepEqual((await materials(admin)).findings, [flag, contacts]);
        // The next test covers ordinary publication. Resolve this review explicitly.
        await pool.query(
          "INSERT INTO trust_reviews(listing_id,fact_hash,rule_version,reviewer_id,decision,reason) VALUES($1,$2,$3,$4,'allow',$5)",
          [entry.listing, snapshot.factHash, RULE_VERSION, admin.id, reason],
        );
        assert.equal(images.media.length, 5);
        assert.equal(images.listing.description, '');
        assert.equal(images.listing.title, '');
        assert.equal(images.listing.price, undefined);
        assert.equal(images.canDecide, true);
        assert.equal(description.listing.title, 'Quota fixture');
        assert.deepEqual(description.media, []);
        assert.equal(description.property.address, '');
        assert.equal((await call(image, text)).status, 403);
        assert.equal((await call(image, photo)).status, 200);
        assert.equal(
          (await assign(agent, ['moderation.photo', 'moderation.text'])).status,
          200,
        );
        const both = await materials(agent);
        assert.equal(both.listing.price, 1000000);
        assert.equal(both.property.address, 'Private address');
        assert.equal(both.media.length, 5);
        assert.equal(
          (
            await call(path + '/decision', text, 'POST', {
              decision: 'reject',
              reason,
              section: 'photos',
            })
          ).status,
          403,
        );
      },
    );
    await t.test(
      'each approval is idempotent and only the second can publish',
      async () => {
        const key = randomUUID();
        const expected = {
          listingId: entry.listing,
          status: 'moderation',
          waitingFor: 'text',
        };
        for (let i = 0; i < 2; i++) {
          const result = await decision(photo, 'approve', key);
          assert.equal(result.status, 201, await result.clone().text());
          assert.deepEqual(await result.json(), expected);
        }
        assert.deepEqual(await list(photo), []);
        assert.equal((await call(image, photo)).status, 404);
        assert.equal((await decision(photo, 'reject')).status, 403);
        assert.equal((await list(text)).length, 1);
        assert.equal((await assign(photo, [])).status, 200);
        assert.equal((await decision(photo, 'approve', key)).status, 403);
        assert.equal((await call(queue, photo)).status, 403);
        assert.equal(
          (await call('/auth/staff-totp/status', photo)).status,
          403,
        );
        const final = await decision(text);
        assert.equal(final.status, 201, await final.clone().text());
        assert.deepEqual(await final.json(), {
          listingId: entry.listing,
          status: 'published',
        });
        assert.equal(
          (
            await pool.query(
              "SELECT 1 FROM listings WHERE id=$1 AND status='published'",
              [entry.listing],
            )
          ).rowCount,
          1,
        );
        assert.equal(
          (
            await pool.query(
              'SELECT 1 FROM moderation_scope_approvals WHERE case_id=$1',
              [entry.caseId],
            )
          ).rowCount,
          2,
        );
      },
    );
    await t.test(
      'own listings and complaints are excluded, removal takes effect immediately',
      async () => {
        const own = await offer(text),
          complaint = await offer(agent);
        await pool.query(
          "UPDATE listings SET status='published',published_at=now() WHERE id=$1",
          [complaint.listing],
        );
        await pool.query(
          'UPDATE moderation_cases SET complaint_review=true WHERE id=$1',
          [complaint.caseId],
        );
        for (const item of [own, complaint]) {
          const request = queue + '/' + item.caseId;
          assert.equal((await call(request + '/materials', text)).status, 404);
          assert.equal(
            (
              await call(request + '/decision', text, 'POST', {
                decision: 'reject',
                reason,
              })
            ).status,
            403,
          );
        }
        assert.deepEqual(await list(text), []);
        assert.equal(
          (
            await call(queue + '/' + own.caseId + '/decision', agent, 'POST', {
              decision: 'reject',
              reason,
              section: 'description',
            })
          ).status,
          201,
        );
        assert.equal((await assign(text, [])).status, 200);
        assert.equal((await call(queue, text)).status, 403);
      },
    );
  },
);
