import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import {
  freshStaffBearer,
  staffBearerHash,
} from './test-helpers/staff-session';
import { migrate } from './modules/database/migrate';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

type Revision = { id: string; version: number; moderationCaseId: string };

test('active listing keeps its public data until an authorized revision is approved', async () => {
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
    async function account(role: 'owner' | 'admin') {
      const id = randomUUID(),
        secret = token();
      await pool.query(
        `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at)
         VALUES($1,$2,'fixture','Редактор объявления',$3,now(),now())`,
        [id, id + '@e2e.test', role],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')`,
        [
          id,
          role === 'admin' ? staffBearerHash(secret) : hash(secret),
          hash(token()),
        ],
      );
      return { id, secret };
    }
    const owner = await account('owner');
    const outsider = await account('owner');
    const reviewer = await account('admin');
    const apartment = { rooms: 2, area: 55, kitchen_area: 10 };
    const listing = (
      await pool.query<{ id: string; published_at: Date }>(
        `WITH address AS (
         INSERT INTO addresses(formatted,locality,point)
         VALUES ('Москва, Тверская улица, 17','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326)) RETURNING id
       ), property AS (
         INSERT INTO properties(created_by,category_code,address_id,attributes)
         SELECT $1,'apartment',id,$2::jsonb FROM address RETURNING id
       ), source AS (
         INSERT INTO listing_sources(kind) VALUES ('direct') RETURNING id
       )
       INSERT INTO listings(property_id,source_id,seller_id,deal_type,title,price,description,terms,status,published_at)
       SELECT property.id,source.id,$1,'sale','Исходный заголовок',1000000,'Достаточно длинное описание исходной квартиры.',
         '{"contactMode":"messages"}', 'published',now()-interval '1 day' FROM property,source RETURNING id,published_at`,
        [owner.id, JSON.stringify(apartment)],
      )
    ).rows[0]!;
    await pool.query(
      `INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants)
       SELECT $1,$2,'photo','fixtures/'||i,'image/png','ready','{"small":{"key":"fixture","mime":"image/png","width":800,"height":600}}'
       FROM generate_series(1,5) i`,
      [listing.id, owner.id],
    );
    function request(
      path: string,
      method: string,
      secret?: string,
      body?: unknown,
      key = randomUUID(),
    ) {
      return fetch(base + path, {
        method,
        signal: AbortSignal.timeout(
          path.startsWith('/media/') && method === 'POST' ? 45_000 : 10_000,
        ),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          ...(secret && { Authorization: 'Bearer ' + secret }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    }
    async function ok<T>(response: Promise<Response>): Promise<T> {
      const result = await response;
      assert.ok(result.ok, `${result.status} ${await result.clone().text()}`);
      return (await result.json()) as T;
    }
    const path = `/listings/${listing.id}/active-edit`;
    const publicPath = `/listings/${listing.id}/public`;
    const snapshot = () =>
      ok<{
        title: string;
        description: string;
        price: string;
        rentalTerms: Record<string, unknown>;
        property: { formatted: string; attributes: { area: number } };
      }>(request(publicPath, 'GET'));
    const readSearchTitle = async () =>
      (
        await pool.query<{ title: string }>(
          'SELECT title FROM public_search_listings WHERE id=$1',
          [listing.id],
        )
      ).rows[0]?.title;
    const hours = { checkInTime: '15:30', checkOutTime: '10:00' };
    const fields = {
      dealType: 'short_rent',
      terms: { contactMode: 'messages', ...hours },
      title: 'Исправленный заголовок',
      description: 'Новое описание квартиры после проверки.',
      price: 1200000,
      attributes: { ...apartment, area: 56 },
    };
    const edit = { version: 1, propertyVersion: 1, ...fields };
    for (const change of [
      { dealType: 'long_rent' },
      { terms: { checkInTime: '24:00' } },
    ]) {
      assert.equal(
        (
          await request(path, 'PATCH', owner.secret, {
            ...edit,
            mode: 'draft',
            ...change,
          })
        ).status,
        400,
      );
    }
    assert.equal((await snapshot()).title, 'Исходный заголовок');
    assert.equal((await request(path, 'GET')).status, 401);
    assert.equal(
      (await request(path, 'PATCH', outsider.secret, edit)).status,
      403,
    );
    assert.equal(
      (
        await request(path, 'PATCH', owner.secret, {
          ...edit,
          address: 'Новый адрес',
        })
      ).status,
      400,
    );
    assert.equal(
      (await request(path, 'PATCH', owner.secret, { ...edit, version: 2 }))
        .status,
      409,
    );
    assert.equal(
      (
        await request(path, 'PATCH', owner.secret, {
          ...edit,
          description: 'Коротко',
        })
      ).status,
      400,
    );
    const draft = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, { ...edit, mode: 'draft' }),
    );
    assert.equal(draft.state, 'draft');
    const heif = await readFile('src/test-helpers/listing-photo.heic');
    const photo = {
      filename: 'iPhone.heif',
      mime: 'image/heif',
      base64: heif.toString('base64'),
    };
    const upload = '/media/active-edit/' + draft.revision.id;
    assert.equal(
      (await request(upload, 'POST', outsider.secret, photo)).status,
      404,
    );
    const staged = await ok<{ id: string; state: string }>(
      request(upload, 'POST', owner.secret, photo),
    );
    assert.equal(staged.state, 'queued');
    const row = (
      await pool.query<{
        content_sha256: string;
        mime: string;
        listing_id: string | null;
      }>(
        'SELECT mime,content_sha256,listing_id FROM media WHERE id=$1 AND active_edit_id=$2',
        [staged.id, draft.revision.id],
      )
    ).rows[0]!;
    assert.equal(row.listing_id, null);
    assert.equal(row.content_sha256, hash(heif));
    assert.match(row.mime, /^image\/(?:jpeg|webp)$/);
    assert.equal(
      (await request('/media/' + staged.id + '/small', 'GET')).status,
      404,
    );
    assert.deepEqual(
      await ok(request(upload + '/' + staged.id, 'DELETE', owner.secret)),
      { ok: true },
    );
    assert.equal((await snapshot()).title, 'Исходный заголовок');
    assert.equal(
      (
        await request(path, 'DELETE', owner.secret, {
          id: draft.revision.id,
          version: draft.revision.version,
        })
      ).status,
      204,
    );
    assert.deepEqual(await ok(request(path, 'GET', owner.secret)), {
      revision: null,
      addressChangeAllowed: true,
    });

    // Visit each directed deal transition on a single private revision.
    const publicBefore = await snapshot();
    let ref: Pick<Revision, 'id' | 'version'> | undefined;
    for (const [i, dealType] of [
      'short_rent',
      'long_rent',
      'sale',
      'long_rent',
      'short_rent',
      'sale',
    ].entries()) {
      const replacementFields = {
        dealType,
        title: 'Новый заголовок ' + (i + 1),
        description: 'Новое описание квартиры после смены сделки ' + (i + 1),
        price: 55000 + i,
        terms: {
          contactMode: 'messages',
          ...(dealType === 'sale' && { saleType: 'direct' }),
          ...(dealType === 'short_rent' && {
            minimumNights: 2,
            guestCapacity: 3,
          }),
          ...(dealType === 'long_rent' && { utilitiesIncluded: true }),
        },
      };
      const saved = await ok<{ state: string; revision: Revision }>(
        request(path, 'PATCH', owner.secret, {
          version: 1,
          propertyVersion: 1,
          mode: 'draft',
          revision: ref,
          ...replacementFields,
        }),
      );
      assert.equal(saved.state, 'draft');
      if (ref) assert.equal(saved.revision.id, ref.id);
      ref = { id: saved.revision.id, version: saved.revision.version };
      const reopened = await ok<{ revision: Revision & { fields: object } }>(
        request(path, 'GET', owner.secret),
      );
      assert.equal(reopened.revision.id, ref.id);
      assert.equal(reopened.revision.version, ref.version);
      assert.deepEqual(reopened.revision.fields, replacementFields);
    }
    assert.ok(ref);
    assert.equal(
      (await request(path, 'DELETE', owner.secret, ref)).status,
      204,
    );
    const publicAfter = await snapshot();
    assert.equal(publicAfter.title, publicBefore.title);
    assert.equal(publicAfter.description, publicBefore.description);
    assert.equal(publicAfter.price, publicBefore.price);

    const key = randomUUID();
    const pending = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, edit, key),
    );
    assert.equal(pending.state, 'pending');
    assert.deepEqual((await snapshot()).rentalTerms, {});
    assert.deepEqual(
      await ok(request(path, 'PATCH', owner.secret, edit, key)),
      pending,
    );
    assert.equal((await snapshot()).title, 'Исходный заголовок');
    assert.equal(await readSearchTitle(), 'Исходный заголовок');
    const editCase = await pool.query<{ state: string }>(
      'SELECT state FROM moderation_cases WHERE id=$1 AND active_edit_id=$2',
      [pending.revision.moderationCaseId, pending.revision.id],
    );
    assert.equal(editCase.rows[0]?.state, 'pending_edit');
    const complaint = await ok<{ id: string }>(
      request('/support/tickets', 'POST', outsider.secret, {
        receipt: randomUUID(),
        topic: 'complaint',
        message: 'Прошу проверить опубликованное объявление.',
        listingId: listing.id,
      }),
    );
    const complaintCase = async () =>
      (
        await pool.query<{
          id: string;
          state: string;
          complaint_review: boolean;
          active_edit_id: string | null;
          listing_version: number;
        }>(
          `SELECT c.id,c.state,c.complaint_review,c.active_edit_id,c.listing_version
         FROM support_tickets t JOIN moderation_cases c ON c.id=t.moderation_case_id WHERE t.id=$1`,
          [complaint.id],
        )
      ).rows[0]!;
    const beforeComplaint = await complaintCase();
    assert.ok(beforeComplaint);
    assert.notEqual(beforeComplaint.id, pending.revision.moderationCaseId);
    assert.equal(beforeComplaint.complaint_review, true);
    assert.equal(beforeComplaint.active_edit_id, null);
    assert.equal(beforeComplaint.state, 'pending');

    const reviewPath = '/admin/moderation/' + pending.revision.moderationCaseId;
    const materials = await ok<{ listing: { title: string } }>(
      request(reviewPath + '/materials', 'GET', reviewer.secret),
    );
    assert.equal(materials.listing.title, fields.title);
    await ok(
      request(reviewPath + '/decision', 'POST', reviewer.secret, {
        decision: 'approve',
        reason: 'Проверили предложенные изменения.',
      }),
    );
    const current = await snapshot();
    assert.deepEqual(current.rentalTerms, hours);
    assert.equal(current.title, fields.title);
    assert.equal(Number(current.price), fields.price);
    assert.equal(current.property.attributes.area, fields.attributes.area);
    assert.equal(current.property.formatted, 'Москва, Тверская улица, 17');
    assert.equal(await readSearchTitle(), fields.title);
    assert.deepEqual(await complaintCase(), {
      ...beforeComplaint,
      listing_version: 2,
    });
    const live = (
      await pool.query(
        'SELECT id,status,version,published_at FROM listings WHERE id=$1',
        [listing.id],
      )
    ).rows[0];
    assert.deepEqual(live, {
      id: listing.id,
      status: 'published',
      version: 2,
      published_at: listing.published_at,
    });

    const newBase = { version: 2, propertyVersion: 2 };
    const rejected = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        dealType: 'long_rent',
        title: 'Отклонённые правки',
      }),
    );
    assert.equal(rejected.state, 'pending');
    const proposed = await ok<{ listing: { terms: Record<string, unknown> } }>(
      request(
        '/admin/moderation/' +
          rejected.revision.moderationCaseId +
          '/materials',
        'GET',
        reviewer.secret,
      ),
    );
    assert.ok(!('checkInTime' in proposed.listing.terms));
    assert.ok(!('checkOutTime' in proposed.listing.terms));
    assert.deepEqual((await snapshot()).rentalTerms, hours);
    await ok(
      request(
        '/admin/moderation/' + rejected.revision.moderationCaseId + '/decision',
        'POST',
        reviewer.secret,
        {
          decision: 'reject',
          reason: 'Название требует исправления.',
        },
      ),
    );
    assert.equal((await snapshot()).title, fields.title);
    assert.deepEqual(await complaintCase(), {
      ...beforeComplaint,
      listing_version: 2,
    });

    const monthlyTerms = {
      contactMode: 'messages',
      commissionPayer: 'owner',
      commission: 30,
      utilitiesIncluded: false,
    };
    const monthly = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        dealType: 'long_rent',
        terms: monthlyTerms,
      }),
    );
    assert.equal(monthly.state, 'pending');
    const monthlyReview =
      '/admin/moderation/' + monthly.revision.moderationCaseId;
    const monthlyMaterials = await ok<{ listing: { terms: object } }>(
      request(monthlyReview + '/materials', 'GET', reviewer.secret),
    );
    assert.deepEqual(monthlyMaterials.listing.terms, monthlyTerms);
    assert.deepEqual((await snapshot()).rentalTerms, hours);
    await ok(
      request(monthlyReview + '/decision', 'POST', reviewer.secret, {
        decision: 'reject',
        reason: 'Условия требуют уточнения.',
      }),
    );

    const mediaDraft = await ok<{ revision: Revision }>(
      request(path, 'PATCH', owner.secret, { ...newBase, mode: 'draft' }),
    );
    const revision = {
      id: mediaDraft.revision.id,
      version: mediaDraft.revision.version,
    };
    const originalPhotos = (
      await pool.query<{ id: string }>(
        `SELECT id FROM media WHERE listing_id=$1 AND kind='photo' ORDER BY id`,
        [listing.id],
      )
    ).rows.map(({ id }) => id);
    const replacement = randomUUID();
    await pool.query(
      `INSERT INTO media(id,active_edit_id,uploaded_by,kind,original_key,mime,state,variants)
       VALUES($1,$2,$3,'photo','fixtures/replacement','image/png','ready','{"small":{"key":"replacement","mime":"image/png","width":800,"height":600}}')`,
      [replacement, revision.id, owner.id],
    );
    assert.equal(
      (await request('/media/' + replacement + '/small', 'GET')).status,
      404,
    );
    const photoIds = [replacement, ...originalPhotos.slice(1)];
    assert.equal(
      (
        await request(path, 'PATCH', owner.secret, {
          ...newBase,
          revision,
          media: { photoIds: photoIds.slice(0, 4) },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int AS count FROM media WHERE listing_id=$1',
          [listing.id],
        )
      ).rows[0].count,
      5,
    );
    const applied = await ok<{
      state: string;
      listing: { version: number; status: string };
    }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        revision,
        media: { photoIds, rotations: { [replacement]: 90 } },
      }),
    );
    assert.equal(applied.state, 'applied');
    assert.equal(applied.listing.version, 3);
    assert.equal(applied.listing.status, 'published');
    assert.deepEqual(
      (
        await pool.query(
          'SELECT id FROM media WHERE listing_id=$1 ORDER BY manual_photo_position',
          [listing.id],
        )
      ).rows,
      photoIds.map((id) => ({ id })),
    );

    await pool.query(
      "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.decide',$2)",
      [outsider.id, reviewer.id],
    );
    const flaggedDescription = 'Внесите предоплату до просмотра квартиры.';
    const flagged = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        version: applied.listing.version,
        description: flaggedDescription,
      }),
    );
    assert.equal(flagged.state, 'pending');
    const trustDecision =
      '/admin/moderation/' + flagged.revision.moderationCaseId + '/decision';
    const approval = {
      decision: 'approve',
      reason: 'Проверены обстоятельства оплаты.',
    };
    assert.equal(
      (await request(trustDecision, 'POST', outsider.secret, approval)).status,
      403,
    );
    outsider.secret = await freshStaffBearer(pool, outsider.id);
    const delegated = await request(
      trustDecision,
      'POST',
      outsider.secret,
      approval,
    );
    assert.equal(delegated.status, 409);
    assert.match(await delegated.text(), /Human trust review required/);
    assert.equal((await snapshot()).description, fields.description);
    assert.equal(
      (await complaintCase()).listing_version,
      applied.listing.version,
    );
    assert.equal(
      (await ok<{ revision: Revision }>(request(path, 'GET', owner.secret)))
        .revision.id,
      flagged.revision.id,
    );
    await ok(request(trustDecision, 'POST', reviewer.secret, approval));
    assert.equal((await snapshot()).description, flaggedDescription);
    assert.deepEqual(
      (
        await pool.query(
          `SELECT reviewer_id, decision, length(fact_hash) AS hash_length
         FROM trust_reviews WHERE listing_id=$1`,
          [listing.id],
        )
      ).rows,
      [{ reviewer_id: reviewer.id, decision: 'allow', hash_length: 64 }],
    );
  } finally {
    await app.close();
    await pool.end();
  }
});
