import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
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
        [id, hash(secret), hash(token())],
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
        signal: AbortSignal.timeout(10000),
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
        property: { formatted: string; attributes: { area: number } };
      }>(request(publicPath, 'GET'));
    const readSearchTitle = async () =>
      (
        await pool.query<{ title: string }>(
          'SELECT title FROM public_search_listings WHERE id=$1',
          [listing.id],
        )
      ).rows[0]?.title;
    const fields = {
      title: 'Исправленный заголовок',
      description: 'Новое описание квартиры после проверки.',
      price: 1200000,
      attributes: { ...apartment, area: 56 },
    };
    const edit = { version: 1, propertyVersion: 1, ...fields };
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
    for (const [description, expectedIssue] of [
      [
        'Подробности о квартире на https://example.test/flat.',
        'external_contact',
      ],
      ['Квартира после ремонта. Общая площадь 57 м².', 'fact_mismatch'],
    ]) {
      const blocked = await request(path, 'PATCH', owner.secret, {
        ...edit,
        description,
      });
      assert.equal(blocked.status, 400);
      const result = (await blocked.json()) as {
        code: string;
        issues: { code: string }[];
      };
      assert.equal(result.code, 'LISTING_TEXT_POLICY');
      assert.ok(result.issues.some(({ code }) => code === expectedIssue));
      assert.equal((await snapshot()).title, 'Исходный заголовок');
    }
    const draft = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, { ...edit, mode: 'draft' }),
    );
    assert.equal(draft.state, 'draft');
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
    });

    const key = randomUUID();
    const pending = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, edit, key),
    );
    assert.equal(pending.state, 'pending');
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
        title: 'Отклонённые правки',
      }),
    );
    assert.equal(rejected.state, 'pending');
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
    const pendingMedia = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        revision,
        media: { photoIds, rotations: { [replacement]: 90 } },
      }),
    );
    assert.equal(pendingMedia.state, 'pending');
    assert.deepEqual(
      (
        await pool.query<{ id: string }>(
          'SELECT id FROM media WHERE listing_id=$1 ORDER BY id',
          [listing.id],
        )
      ).rows.map(({ id }) => id),
      originalPhotos,
    );
    assert.equal(
      (await request('/media/' + replacement + '/small', 'GET')).status,
      404,
    );
    await ok(
      request(
        '/admin/moderation/' +
          pendingMedia.revision.moderationCaseId +
          '/decision',
        'POST',
        reviewer.secret,
        { decision: 'approve', reason: 'Фотографии объекта проверены.' },
      ),
    );
    const reorderedPhotoIds = [...photoIds].reverse();
    const applied = await ok<{
      state: string;
      listing: { version: number; status: string };
    }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        version: 3,
        media: {
          photoIds: reorderedPhotoIds,
          rotations: { [replacement]: 180 },
        },
      }),
    );
    assert.equal(applied.state, 'applied');
    assert.equal(applied.listing.version, 4);
    assert.equal(applied.listing.status, 'published');
    assert.deepEqual(
      (
        await pool.query<{ id: string; rotation: number }>(
          'SELECT id,rotation FROM media WHERE listing_id=$1 ORDER BY manual_photo_position',
          [listing.id],
        )
      ).rows.map(({ id, rotation }) => ({ id, rotation })),
      reorderedPhotoIds.map((id) => ({
        id,
        rotation: id === replacement ? 180 : 0,
      })),
    );

    const planDraft = await ok<{ revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        version: applied.listing.version,
        mode: 'draft',
      }),
    );
    const floorPlanId = randomUUID();
    await pool.query(
      `INSERT INTO media(id,active_edit_id,uploaded_by,kind,original_key,mime,state,variants)
       VALUES($1,$2,$3,'floor_plan','fixtures/plan','image/png','ready','{"small":{"key":"plan","mime":"image/png","width":800,"height":600}}')`,
      [floorPlanId, planDraft.revision.id, owner.id],
    );
    const pendingPlan = await ok<{ state: string; revision: Revision }>(
      request(path, 'PATCH', owner.secret, {
        ...newBase,
        version: applied.listing.version,
        revision: {
          id: planDraft.revision.id,
          version: planDraft.revision.version,
        },
        media: { photoIds: reorderedPhotoIds, floorPlanIds: [floorPlanId] },
      }),
    );
    assert.equal(pendingPlan.state, 'pending');
    await ok(
      request(
        '/admin/moderation/' +
          pendingPlan.revision.moderationCaseId +
          '/decision',
        'POST',
        reviewer.secret,
        { decision: 'reject', reason: 'Планировка не соответствует объекту.' },
      ),
    );
    assert.equal(
      (await request('/media/' + floorPlanId + '/small', 'GET')).status,
      404,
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
