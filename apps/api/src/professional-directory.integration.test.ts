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
import {
  freshStaffBearer,
  staffBearerHash,
} from './test-helpers/staff-session';
import { migrate } from './modules/database/migrate';

test('public directory uses the services, specializations, districts and agency INN published by each profile', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => db.end());
  await migrate(db);
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const base = (await app.getUrl()) + '/v1/search/';
  async function account(role: string) {
    const id = randomUUID(),
      secret = token();
    await db.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,registration_approval_state,email_verified_at,phone_verified_at) VALUES($1,$2,'fixture','Test',$3,'approved',now(),now())",
      [id, id + '@example.test', role],
    );
    await acceptFixtureDocuments(db, id);
    await db.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [
        id,
        role === 'admin' ? staffBearerHash(secret) : hash(secret),
        hash(token()),
      ],
    );
    return { id, secret };
  }
  async function save(route: string, secret: string, body: object) {
    return fetch(base + route, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer ' + secret,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }
  async function listingAuthors(id: string) {
    const response = await fetch(base + '../listings/' + id + '/public');
    assert.equal(response.status, 200);
    const { professionals } = (await response.json()) as {
      professionals: {
        id: string;
        kind: 'agent' | 'agency';
        rating: number | null;
        showRating: boolean;
        reviewCount: number;
        writtenReviewCount: number;
        activeListings: number;
      }[];
    };
    for (const author of professionals) {
      assert.deepEqual(Object.keys(author).sort(), [
        'activeListings',
        'id',
        'imageId',
        'kind',
        'name',
        'rating',
        'registeredMonth',
        'reviewCount',
        'showRating',
        'writtenReviewCount',
      ]);
    }
    return professionals;
  }
  async function find(query: Record<string, string>) {
    const response = await fetch(
      base +
        'professionals?' +
        new URLSearchParams({ regionCode: 'moscow', ...query }),
    );
    assert.equal(response.status, 200);
    return response.json() as Promise<{
      items: {
        id: string;
        name: string;
        publicInn?: string | null;
        rating?: number | null;
        reviewCount?: number;
        writtenReviewCount?: number;
        reviewExcerpt?: string | null;
        experienceYears?: number | null;
        agencies?: { id: string; name: string }[];
        agencyCount?: number;
        services?: string[];
        districts?: { regionCode: string; name: string }[];
      }[];
      counts: { agent: number; agency: number };
      hasMore: boolean;
      agencyFilter?: { id: string; name: string } | null;
    }>;
  }
  const agent = await account('agent'),
    manager = await account('agency');
  const org = randomUUID(),
    personal = 'professional-profile',
    orgRoute = personal + '/agency/' + org;
  await db.query(
    "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Org','agency',$2)",
    [org, manager.id],
  );
  await db.query(
    "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
    [org, manager.id],
  );
  const form = {
    name: 'Агент Алёна',
    published: true,
    regionCodes: ['moscow', 'moscow_oblast'],
  };
  const districts = [
    { regionCode: 'moscow', name: 'Северный' },
    { regionCode: 'moscow_oblast', name: 'Центральный' },
  ];
  assert.equal(
    (await save(personal, agent.secret, { ...form, publicInn: '7731055456' }))
      .status,
    400,
  );
  assert.equal(
    (
      await save(personal, agent.secret, {
        ...form,
        districts: [{ regionCode: 'unknown', name: 'Test' }],
      })
    ).status,
    400,
  );
  const a = await save(personal, agent.secret, {
    ...form,
    services: ['buy'],
    specializations: ['secondary'],
    districts,
  });
  assert.equal(a.status, 200);
  const { id: agentProfile } = (await a.json()) as { id: string };
  const agencyForm = {
    ...form,
    name: 'Агентство Фасад',
    regionCodes: ['moscow'],
  };
  assert.equal((await save(orgRoute, agent.secret, agencyForm)).status, 403);
  assert.equal(
    (
      await save(orgRoute, manager.secret, {
        ...agencyForm,
        publicInn: '7731055454',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await save(orgRoute, manager.secret, {
        ...agencyForm,
        publicInn: '123456789012',
      })
    ).status,
    400,
  );
  const agency = await save(orgRoute, manager.secret, {
    ...agencyForm,
    services: ['sell', 'buy'],
    specializations: ['commercial'],
    districts: [districts[0]],
    publicInn: '7731055456',
  });
  assert.equal(agency.status, 200);
  // Legacy profile editors omit new fields; an explicit null/empty is required to clear them.
  assert.equal((await save(orgRoute, manager.secret, agencyForm)).status, 200);
  const visible = await find({
    kind: 'agency',
    q: '7731055456',
    service: 'buy',
    specialization: 'commercial',
    district: 'СЕВ',
  });
  assert.deepEqual(visible.counts, { agent: 0, agency: 1 });
  assert.equal(visible.items[0]?.publicInn, '7731055456');
  assert.deepEqual(visible.items[0]?.services, ['sell', 'buy']);
  assert.deepEqual(visible.items[0]?.districts, [districts[0]]);
  assert.deepEqual((await find({ q: 'фасад' })).counts, {
    agent: 0,
    agency: 1,
  });
  assert.deepEqual((await find({ q: '7731055' })).counts, {
    agent: 0,
    agency: 0,
  });
  assert.deepEqual(
    (await find({ q: 'АЛЕНА' })).items.map((item) => item.id),
    [agentProfile],
  );
  assert.deepEqual((await find({ service: 'buy', district: 'центр' })).counts, {
    agent: 0,
    agency: 0,
  });
  assert.deepEqual(
    (await find({ regionCode: 'moscow_oblast', district: 'центр' })).counts,
    { agent: 1, agency: 0 },
  );
  const compact = await find({ service: 'buy' });
  assert.deepEqual(compact.counts, { agent: 1, agency: 1 });
  assert.deepEqual(Object.keys(compact.items[0]!).sort(), [
    'id',
    'kind',
    'name',
  ]);
  async function sitemapIds(after?: string) {
    const query = new URLSearchParams({ scope: 'professionals' });
    if (after) query.set('after', after);
    const response = await fetch(base + 'sitemap?' + query);
    assert.equal(response.status, 200);
    return ((await response.json()) as { id: string }[]).map((row) => row.id);
  }
  const publicIds = visible.items
    .map((row) => row.id)
    .concat(agentProfile)
    .sort();
  assert.deepEqual(await sitemapIds(), publicIds);
  assert.deepEqual(await sitemapIds(publicIds[0]), publicIds.slice(1));
  const partition = await fetch(
    base + 'sitemap/partitions?scope=professionals',
  );
  assert.equal(partition.status, 200);
  assert.deepEqual(await partition.json(), {
    pageSize: 49999,
    cursors: [null],
  });
  assert.equal((await fetch(base + 'sitemap?scope=staff')).status, 400);
  const detail = (await (
    await fetch(base + 'professionals/' + agentProfile)
  ).json()) as {
    districts: unknown[];
    specializations: string[];
    publicInn: string | null;
    listingDeals: string[];
    listingPortfolioCount: number;
  };
  assert.deepEqual(detail.districts, districts);
  assert.deepEqual(detail.specializations, ['secondary']);
  assert.equal(detail.publicInn, null);
  assert.deepEqual(detail.listingDeals, []);
  assert.equal(detail.listingPortfolioCount, 0);

  await t.test(
    'approved reviews alone contribute to each profile rating',
    async () => {
      const reviewer = await account('buyer'),
        other = await account('buyer'),
        moderator = await account('admin');
      const agencyId = (await find({ q: 'Фасад' })).items[0]!.id;
      const reviewPath = (id: string) =>
        base + 'professionals/' + id + '/reviews';
      const queue = base + '../admin/professional-reviews';
      async function post(url: string, body: object, secret?: string) {
        return fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
          },
          body: JSON.stringify(body),
        });
      }
      const review = { rating: 4, text: 'Понятно объяснил порядок покупки.' };
      assert.equal((await post(reviewPath(agentProfile), review)).status, 401);
      assert.equal(
        (await post(reviewPath(agentProfile), review, agent.secret)).status,
        403,
      );
      assert.equal(
        (await post(reviewPath(agencyId), review, manager.secret)).status,
        403,
      );
      assert.equal(
        (
          await post(
            reviewPath(agentProfile),
            { ...review, rating: 6 },
            reviewer.secret,
          )
        ).status,
        400,
      );
      const add = await post(reviewPath(agentProfile), review, reviewer.secret);
      assert.equal(add.status, 201);
      const row = (await add.json()) as { id: string; state: string };
      assert.equal(row.state, 'pending');
      assert.deepEqual(
        await (
          await post(reviewPath(agentProfile), review, reviewer.secret)
        ).json(),
        row,
      );
      assert.equal(
        (
          await post(
            reviewPath(agentProfile),
            { ...review, rating: 1 },
            reviewer.secret,
          )
        ).status,
        409,
      );
      const agencyReview = (await (
        await post(
          reviewPath(agencyId),
          { ...review, rating: 2, authorName: 'Клиент' },
          reviewer.secret,
        )
      ).json()) as { id: string };
      const second = (await (
        await post(
          reviewPath(agentProfile),
          { ...review, rating: 5 },
          other.secret,
        )
      ).json()) as { id: string };
      async function reviews(id: string, page = 1) {
        const response = await fetch(reviewPath(id) + '?page=' + page);
        assert.equal(response.status, 200);
        return response.json() as Promise<{
          items: {
            id: string;
            text: string;
            authorName: string;
            createdAt: string;
          }[];
          rating: number | null;
          reviewCount: number;
          hasMore: boolean;
        }>;
      }
      assert.deepEqual(await reviews(agentProfile), {
        items: [],
        rating: null,
        reviewCount: 0,
        writtenReviewCount: 0,
        hasMore: false,
        page: 1,
      });
      assert.equal((await fetch(queue)).status, 401);
      assert.equal(
        (
          await fetch(queue, {
            headers: { Authorization: 'Bearer ' + agent.secret },
          })
        ).status,
        403,
      );
      const queueRes = await fetch(queue, {
        headers: { Authorization: 'Bearer ' + moderator.secret },
      });
      assert.equal(queueRes.status, 200);
      const pending = (await queueRes.json()) as {
        items: { id: string; profileId: string }[];
      };
      assert.equal(pending.items.length, 3);
      assert.equal(
        pending.items.find((x) => x.id === row.id)?.profileId,
        agentProfile,
      );
      const approve = (id: string, secret: string, decision = 'approve') =>
        post(queue + '/' + id + '/decision', { decision }, secret);
      assert.equal((await approve(row.id, agent.secret)).status, 403);
      assert.equal((await approve(row.id, moderator.secret)).status, 200);
      assert.equal((await approve(row.id, moderator.secret)).status, 200);
      assert.equal(
        (await approve(row.id, moderator.secret, 'reject')).status,
        409,
      );
      assert.equal((await approve(second.id, moderator.secret)).status, 200);
      assert.equal(
        (await approve(agencyReview.id, moderator.secret, 'reject')).status,
        200,
      );
      const published = await reviews(agentProfile);
      assert.equal(published.rating, 4.5);
      assert.equal(published.reviewCount, 2);
      assert.ok(
        published.items.every(
          (x) => x.authorName === 'Пользователь RAUI' && !('authorId' in x),
        ),
      );
      const detail = (await (
        await fetch(base + 'professionals/' + agentProfile)
      ).json()) as { rating: number; reviewCount: number };
      assert.equal(detail.rating, 4.5);
      assert.equal(detail.reviewCount, 2);
      const cards = await find({ kind: 'agent', q: 'АЛЕНА' });
      assert.equal(cards.items[0]?.rating, 4.5);
      assert.equal(cards.items[0]?.reviewCount, 2);
      assert.equal((await reviews(agencyId)).reviewCount, 0);
      assert.equal((await reviews(agencyId)).rating, null);
      const named = await post(
        reviewPath(agencyId),
        { rating: 5, text: 'Помогли выбрать помещение.', authorName: 'Ирина' },
        other.secret,
      );
      assert.equal(named.status, 201);
      const namedId = ((await named.json()) as { id: string }).id;
      assert.equal((await approve(namedId, moderator.secret)).status, 200);
      const approvedAgency = await reviews(agencyId);
      assert.equal(approvedAgency.rating, 5);
      assert.equal(approvedAgency.reviewCount, 1);
      assert.equal(approvedAgency.items[0]?.authorName, 'Ирина');
      assert.equal(approvedAgency.items[0]?.text, 'Помогли выбрать помещение.');
      const agencyCard = (await find({ kind: 'agency', q: 'Фасад' })).items[0]!;
      assert.equal(agencyCard.rating, 5);
      assert.equal(agencyCard.reviewCount, 1);
      await db.query(
        `WITH authors AS (
        INSERT INTO users(email,password_hash,display_name,role)
        SELECT 'review-page-'||i||'@example.test','fixture','Reader','buyer' FROM generate_series(1,9) i RETURNING id)
        INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,decided_at,decided_by)
        SELECT $1,id,'Reader',4,'Feedback','approved',now(),$2 FROM authors`,
        [agentProfile, moderator.id],
      );
      const firstPage = await reviews(agentProfile),
        lastPage = await reviews(agentProfile, 2);
      assert.equal(firstPage.reviewCount, 11);
      assert.equal(firstPage.hasMore, true);
      assert.equal(firstPage.items.length, 10);
      assert.equal(lastPage.hasMore, false);
      assert.equal(lastPage.items.length, 1);
      assert.equal(
        new Set([...firstPage.items, ...lastPage.items].map((item) => item.id))
          .size,
        11,
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM audit_events WHERE action='professional.review.decided'",
          )
        ).rows[0]!.n,
        4,
      );
    },
  );

  await t.test(
    'profile owners answer and appeal without exposing private appeal information',
    async () => {
      const author = await account('admin');
      const originalModerator = await account('admin');
      const moderator = await account('admin');
      const delegate = await account('owner');
      const organizationMember = await account('admin');
      const agencyId = (await find({ q: 'Фасад' })).items[0]!.id;
      const api = (await app.getUrl()) + '/v1/';
      const call = (
        path: string,
        method = 'GET',
        secret?: string,
        body?: unknown,
      ) =>
        fetch(api + path, {
          method,
          headers: {
            'content-type': 'application/json',
            ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const publicPath = `search/professionals/${agencyId}/reviews`;
      const ownerPath = `account/professional-reviews/${agencyId}`;
      const queue = 'admin/professional-review-appeals';
      type Review = {
        id: string;
        ownerReply: { text: string; createdAt: string; version: number } | null;
        appeal: {
          state: string;
          reason: string;
          explanation: string | null;
        } | null;
      };
      type ReviewPage = {
        items: Review[];
        reviewCount: number;
        rating: number | null;
      };
      type StaffPage = { items: Review[]; canDecide: boolean };
      const json = async <T>(response: Response) =>
        (await response.json()) as T;
      const agenda = (profileId: string) =>
        `account/professional-reviews/${profileId}`;
      const review = {
        rating: 1,
        text: 'Текст тестового отзыва',
        authorName: 'Тестовый клиент',
      };
      const submitted = await call(publicPath, 'POST', author.secret, review);
      assert.equal(submitted.status, 201);
      const { id } = await json<{ id: string }>(submitted);
      const detail = `${ownerPath}/${id}`;
      const replyPath = detail + '/reply';
      const appealPath = detail + '/appeal';
      const decision = `${queue}/${id}/decision`;
      const approve = (reviewId: string) =>
        call(
          `admin/professional-reviews/${reviewId}/decision`,
          'POST',
          originalModerator.secret,
          { decision: 'approve' },
        );
      const speak = (text: string, version: number, secret = manager.secret) =>
        call(replyPath, 'PATCH', secret, { text, version });
      assert.equal((await call(ownerPath)).status, 401);
      assert.equal((await call(ownerPath, 'GET', agent.secret)).status, 404);
      assert.equal((await call(detail, 'GET', manager.secret)).status, 404);
      assert.equal((await speak('Пока нельзя', 0)).status, 404);
      assert.equal((await approve(id)).status, 200);
      const owned = await call(detail, 'GET', manager.secret);
      assert.equal(owned.status, 200);
      assert.equal(owned.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual((await json<Review>(owned)).ownerReply, null);
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
        [org, organizationMember.id],
      );
      assert.equal(
        (await speak('Ответ коллеги', 0, organizationMember.secret)).status,
        404,
      );
      assert.equal((await speak('   ', 0)).status, 400);
      assert.equal((await speak('а'.repeat(1501), 0)).status, 400);
      const posted = await speak('Спасибо за обратную связь', 0);
      assert.equal(posted.status, 200);
      const firstReply = (await json<Review>(posted)).ownerReply!;
      assert.equal(firstReply.version, 1);
      assert.ok(!Number.isNaN(Date.parse(firstReply.createdAt)));
      assert.deepEqual(
        (await json<Review>(await speak(firstReply.text, 0))).ownerReply,
        firstReply,
      );
      const concurrent = await Promise.all([
        speak('Первый вариант', 1),
        speak('Второй вариант', 1),
      ]);
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      const updated = (
        await json<Review>(concurrent.find((r) => r.status === 200)!)
      ).ownerReply!;
      assert.equal(updated.version, 2);
      assert.equal(updated.createdAt, firstReply.createdAt);
      const sent = await call(appealPath, 'POST', manager.secret, {
        reason: 'Проверить обстоятельства',
      });
      assert.equal(sent.status, 201);
      const requested = await json<Review>(sent);
      assert.equal(requested.appeal?.state, 'pending');
      assert.deepEqual(
        await json<Review>(
          await call(appealPath, 'POST', manager.secret, {
            reason: requested.appeal!.reason,
          }),
        ),
        requested,
      );
      assert.equal(
        (
          await call(appealPath, 'POST', manager.secret, {
            reason: 'Другая причина',
          })
        ).status,
        409,
      );

      const visible = await json<ReviewPage>(await call(publicPath));
      const published = visible.items.find((item) => item.id === id)!;
      assert.deepEqual(published.ownerReply, {
        text: updated.text,
        createdAt: updated.createdAt,
      });
      assert.equal('appeal' in published, false);
      assert.equal(visible.rating, 3);
      assert.equal(visible.reviewCount, 2);
      assert.equal((await call(queue, 'GET', manager.secret)).status, 403);
      const queueResponse = await call(queue, 'GET', moderator.secret);
      assert.equal(queueResponse.status, 200);
      const eligibleCases = await json<StaffPage>(queueResponse);
      assert.equal(eligibleCases.items[0]?.id, id);
      assert.equal(eligibleCases.canDecide, true);
      const outcome = {
        decision: 'remove',
        explanation: 'Подтверждена связь с другим объектом',
      };
      for (const recused of [author, originalModerator, organizationMember]) {
        assert.deepEqual(
          (await json<ReviewPage>(await call(queue, 'GET', recused.secret)))
            .items,
          [],
        );
        assert.equal(
          (await call(decision, 'POST', recused.secret, outcome)).status,
          403,
        );
      }

      await db.query(
        "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.read',$2)",
        [delegate.id, moderator.id],
      );
      assert.equal((await call(queue, 'GET', delegate.secret)).status, 403);
      delegate.secret = await freshStaffBearer(db, delegate.id);
      const readOnly = await call(queue, 'GET', delegate.secret);
      assert.equal(readOnly.status, 200);
      assert.equal((await json<StaffPage>(readOnly)).canDecide, false);
      assert.equal(
        (await call(decision, 'POST', delegate.secret, outcome)).status,
        403,
      );
      await db.query(
        "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.decide',$2)",
        [delegate.id, moderator.id],
      );
      const lock = await db.connect();
      try {
        await lock.query('BEGIN');
        await lock.query(
          'SELECT id FROM professional_reviews WHERE id=$1 FOR UPDATE',
          [id],
        );
        const attempted = call(decision, 'POST', delegate.secret, outcome);
        let waiting = false;
        for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
          const result = await db.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE OF v,a%'",
          );
          waiting = Boolean(result.rowCount);
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 15));
        }
        assert.equal(waiting, true);
        await lock.query(
          "DELETE FROM staff_permission_grants WHERE user_id=$1 AND permission='moderation.decide'",
          [delegate.id],
        );
        await lock.query('COMMIT');
        assert.equal((await attempted).status, 403);
      } finally {
        await lock.query('ROLLBACK');
        lock.release();
      }
      assert.equal(
        (await json<StaffPage>(await call(queue, 'GET', delegate.secret)))
          .canDecide,
        false,
      );

      const removed = await call(decision, 'POST', moderator.secret, outcome);
      assert.equal(removed.status, 200);
      const resolved = await json<Review>(removed);
      assert.equal(resolved.appeal?.state, 'removed');
      assert.equal(resolved.appeal?.explanation, outcome.explanation);
      assert.deepEqual(
        await json<Review>(
          await call(decision, 'POST', moderator.secret, outcome),
        ),
        resolved,
      );
      assert.equal(
        (
          await call(decision, 'POST', moderator.secret, {
            ...outcome,
            decision: 'dismiss',
          })
        ).status,
        409,
      );
      assert.deepEqual(
        await json<Review>(await call(detail, 'GET', manager.secret)),
        resolved,
      );
      assert.equal((await speak('После удаления', 2)).status, 409);
      const privatePage = await json<ReviewPage>(
        await call(ownerPath, 'GET', manager.secret),
      );
      assert.deepEqual(
        privatePage.items.find((item) => item.id === id),
        resolved,
      );
      const afterRemoval = await json<ReviewPage>(await call(publicPath));
      assert.equal(
        afterRemoval.items.some((item) => item.id === id),
        false,
      );
      assert.equal(afterRemoval.rating, 5);
      assert.equal(afterRemoval.reviewCount, 1);
      const profile = await json<{ rating: number; reviewCount: number }>(
        await call(`search/professionals/${agencyId}`),
      );
      assert.equal(profile.rating, 5);
      assert.equal(profile.reviewCount, 1);
      const card = (await find({ kind: 'agency', q: 'Фасад' })).items[0]!;
      assert.equal(card.rating, 5);
      assert.equal(card.reviewCount, 1);

      const agentReviewPath = `search/professionals/${agentProfile}/reviews`;
      const { id: agentReviewId } = await json<{ id: string }>(
        await call(agentReviewPath, 'POST', author.secret, {
          ...review,
          rating: 5,
        }),
      );
      assert.equal((await approve(agentReviewId)).status, 200);
      const agentDetail = `${agenda(agentProfile)}/${agentReviewId}`;
      assert.equal(
        (await call(agentDetail, 'GET', manager.secret)).status,
        404,
      );
      assert.equal(
        (
          await call(agentDetail + '/appeal', 'POST', agent.secret, {
            reason: 'Проверка условий',
          })
        ).status,
        201,
      );
      const dismissed = await call(
        `${queue}/${agentReviewId}/decision`,
        'POST',
        moderator.secret,
        {
          decision: 'dismiss',
          explanation: 'Проверка подтвердила сведения',
        },
      );
      assert.equal(dismissed.status, 200);
      assert.equal((await json<Review>(dismissed)).appeal?.state, 'dismissed');
      const stillPublic = (
        await json<ReviewPage>(await call(agentReviewPath))
      ).items.find((item) => item.id === agentReviewId)!;
      assert.equal('appeal' in stillPublic, false);
    },
  );

  await t.test(
    'both profile types filter active listings, availability and pages by deal and region',
    async () => {
      const agencyId = (await find({ q: 'Фасад' })).items[0]!.id;
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
        [org, agent.id],
      );
      const addr = randomUUID(),
        property = randomUUID(),
        source = randomUUID();
      await db.query(
        "INSERT INTO addresses(id,formatted,locality,region_code,point) VALUES($1,'Fixture','Москва','moscow',ST_SetSRID(ST_MakePoint(37,55),4326))",
        [addr],
      );
      await db.query(
        "INSERT INTO properties(id,created_by,category_code,address_id) VALUES($1,$2,'apartment',$3)",
        [property, agent.id, addr],
      );
      await db.query(
        "INSERT INTO listing_sources(id,kind,organization_id) VALUES($1,'agency',$2)",
        [source, org],
      );
      const offers = await db.query<{ id: string }>(
        `INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,price,title,status,published_at)
      SELECT $1,$2,$3,$4,'sale',100,'Offer '||i,'published',statement_timestamp() FROM generate_series(1,13) i RETURNING id`,
        [property, source, agent.id, org],
      );
      await db.query(
        `INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,price,title,status,published_at)
      VALUES($1,$2,$3,$4,'sale',100,'Expired','published',now()-interval '721 hours'),($1,$2,$3,$4,'sale',100,'Paused','paused',now())`,
        [property, source, agent.id, org],
      );
      async function listings(id: string, query: Record<string, string> = {}) {
        const res = await fetch(
          base + 'professionals/' + id + '?' + new URLSearchParams(query),
        );
        assert.equal(res.status, 200);
        return res.json() as Promise<{
          listingCount: number;
          listingPageCount: number;
          listingCountsByRegion: Record<string, number>;
          listingDeals: string[];
          listingPortfolioCount: number;
          listings: { id: string; deal_type: string }[];
        }>;
      }
      for (const id of [agentProfile, agencyId]) {
        const pages = await Promise.all(
          ['1', '2'].map((page) =>
            listings(id, { regionCode: 'moscow', page }),
          ),
        );
        assert.equal(pages[0]!.listingCount, 13);
        assert.equal(pages[0]!.listingPageCount, 2);
        assert.deepEqual(pages[0]!.listingDeals, ['sale']);
        assert.equal(pages[0]!.listingPortfolioCount, 13);
        assert.deepEqual(
          pages.map((x) => x.listings.length),
          [12, 1],
        );
        assert.deepEqual(
          pages.flatMap((x) => x.listings.map((item) => item.id)).sort(),
          offers.rows.map((x) => x.id).sort(),
        );
      }

      const anotherAgent = await account('agent');
      const suburbanAddress = randomUUID(),
        suburbanProperty = randomUUID(),
        direct = randomUUID();
      await db.query(
        "INSERT INTO addresses(id,formatted,locality,region_code,point) VALUES($1,'Suburban fixture','Химки','moscow_oblast',ST_SetSRID(ST_MakePoint(37.4,55.9),4326))",
        [suburbanAddress],
      );
      await db.query(
        "INSERT INTO properties(id,created_by,category_code,address_id) VALUES($1,$2,'apartment',$3)",
        [suburbanProperty, agent.id, suburbanAddress],
      );
      await db.query(
        "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
        [direct],
      );
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
        [org, anotherAgent.id],
      );
      const sharedRentals = await db.query<{ id: string }>(
        `INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,price,title,status,published_at)
         SELECT $1,$2,$3,$4,CASE WHEN n<8 THEN 'long_rent' ELSE 'short_rent' END,
           100,'Rental '||n,'published',statement_timestamp()
         FROM generate_series(1,13) n RETURNING id`,
        [property, source, agent.id, org],
      );
      const additional = await db.query<{ id: string; title: string }>(
        `INSERT INTO listings(property_id,source_id,seller_id,organization_id,deal_type,price,title,status,published_at) VALUES
         ($1,$3,$5,$7,'long_rent',100,'Suburban long','published',now()),
         ($1,$3,$5,$7,'short_rent',100,'Suburban short','published',now()),
         ($1,$4,$5,NULL,'short_rent',100,'Personal portfolio','published',now()),
         ($2,$3,$6,$7,'long_rent',100,'Agency portfolio','published',now()),
         ($2,$4,$6,NULL,'short_rent',100,'Other portfolio','published',now()),
         ($1,$3,$5,$7,'long_rent',100,'Paused rental','paused',now()),
         ($2,$3,$5,$7,'short_rent',100,'Expired rental','published',now()-interval '721 hours')
         RETURNING id,title`,
        [
          suburbanProperty,
          property,
          source,
          direct,
          agent.id,
          anotherAgent.id,
          org,
        ],
      );
      const idByTitle = new Map(
        additional.rows.map(({ title, id }) => [title, id]),
      );
      for (const id of [agentProfile, agencyId]) {
        const agency = id === agencyId;
        const pages = await Promise.all(
          ['1', '2'].map((page) =>
            listings(id, { deal: 'rent', regionCode: 'moscow', page }),
          ),
        );
        const cityRentals = pages.flatMap((page) => page.listings);
        assert.deepEqual(
          pages.map((page) => page.listings.length),
          [12, agency ? 2 : 1],
        );
        assert.deepEqual(
          new Set(cityRentals.map(({ deal_type }) => deal_type)),
          new Set(['long_rent', 'short_rent']),
        );
        assert.deepEqual(
          cityRentals.map(({ id }) => id).sort(),
          [
            ...sharedRentals.rows.map(({ id }) => id),
            ...(agency ? [idByTitle.get('Agency portfolio')] : []),
          ].sort(),
        );
        for (const page of pages) {
          assert.equal(page.listingCount, 16);
          assert.equal(page.listingPortfolioCount, 29);
          assert.equal(page.listingPageCount, 2);
          assert.deepEqual(page.listingCountsByRegion, {
            moscow: agency ? 14 : 13,
            moscow_oblast: agency ? 2 : 3,
          });
          assert.deepEqual(page.listingDeals, ['sale', 'rent']);
        }
        const suburbs = await listings(id, {
          deal: 'rent',
          regionCode: 'moscow_oblast',
        });
        assert.equal(suburbs.listingCount, 16);
        assert.equal(suburbs.listingPortfolioCount, 29);
        assert.equal(suburbs.listingPageCount, 1);
        assert.deepEqual(
          suburbs.listings.map(({ id }) => id).sort(),
          [
            idByTitle.get('Suburban long'),
            idByTitle.get('Suburban short'),
            ...(agency ? [] : [idByTitle.get('Personal portfolio')]),
          ].sort(),
        );
        const suburbanSales = await listings(id, {
          deal: 'sale',
          regionCode: 'moscow_oblast',
        });
        assert.deepEqual(suburbanSales.listings, []);
        assert.equal(suburbanSales.listingPageCount, 0);
        assert.equal(suburbanSales.listingCount, 13);
        assert.equal(suburbanSales.listingPortfolioCount, 29);
        assert.deepEqual(suburbanSales.listingCountsByRegion, { moscow: 13 });
        assert.deepEqual(suburbanSales.listingDeals, ['sale', 'rent']);
        const all = await listings(id);
        assert.equal(all.listingCount, 29);
        assert.equal(all.listingPortfolioCount, 29);
        assert.equal(all.listingPageCount, 3);
        assert.deepEqual(all.listingDeals, ['sale', 'rent']);
      }
      // A member's own listing does not advertise their agency. Conversely,
      // an agency listing must not pick an arbitrary member as its agent.
      assert.deepEqual(
        (await listingAuthors(idByTitle.get('Personal portfolio')!)).map(
          (a) => a.id,
        ),
        [agentProfile],
      );
      assert.deepEqual(
        (await listingAuthors(idByTitle.get('Agency portfolio')!)).map(
          (a) => a.id,
        ),
        [agencyId],
      );
      assert.deepEqual(
        await listingAuthors(idByTitle.get('Other portfolio')!),
        [],
      );
      // Distinct totals expose any mixing of the two portfolios. Neither
      // paused nor expired offers count, and multiple regions do not duplicate authors.
      await db.query(
        `INSERT INTO listings(property_id,source_id,seller_id,deal_type,price,title,status,published_at)
         VALUES($1,$2,$3,'sale',100,'Extra personal listing','published',now())`,
        [property, direct, agent.id],
      );
      const authors = await listingAuthors(offers.rows[0]!.id);
      assert.deepEqual(
        authors.map(({ id, kind, activeListings }) => [
          id,
          kind,
          activeListings,
        ]),
        [
          [agencyId, 'agency', 29],
          [agentProfile, 'agent', 30],
        ],
      );
      for (const author of authors) {
        const profile = await listings(author.id);
        assert.equal(author.activeListings, profile.listingPortfolioCount);
      }
      assert.equal(
        (
          await fetch(
            base + 'professionals/' + agentProfile + '?deal=short_rent',
          )
        ).status,
        400,
      );
    },
  );

  // Apply filters before counting/ranking even when more than one page is present.
  for (let i = 0; i < 12; i++) {
    const extra = await account('agent');
    const row = await db.query<{ id: string }>(
      "INSERT INTO public_professional_profiles(agent_id,display_name,published_at,services,specializations) VALUES ($1,$2,now(),ARRAY['buy'],ARRAY['secondary']) RETURNING id",
      [extra.id, 'Test ' + i],
    );
    await db.query(
      "INSERT INTO public_professional_regions(profile_id,region_code,district_names) VALUES ($1,'moscow',ARRAY['Северный'])",
      [row.rows[0]!.id],
    );
  }
  const filters = {
    kind: 'agent',
    service: 'buy',
    specialization: 'secondary',
    district: 'Север',
  };
  const first = await find(filters),
    second = await find({ ...filters, page: '2' });
  assert.equal(first.counts.agent, 13);
  assert.equal(first.counts.agency, 0);
  assert.equal(first.items.length, 12);
  assert.equal(first.hasMore, true);
  assert.equal(second.items.length, 1);
  assert.equal(second.hasMore, false);
  assert.equal(
    new Set([...first.items, ...second.items].map((x) => x.id)).size,
    13,
  );
  assert.equal(
    (
      await save(orgRoute, manager.secret, {
        ...agencyForm,
        publicInn: null,
        services: [],
        districts: [],
      })
    ).status,
    200,
  );
  assert.deepEqual((await find({ q: '7731055456' })).counts, {
    agent: 0,
    agency: 0,
  });
  assert.equal(
    (await save(personal, agent.secret, { ...form, published: false })).status,
    200,
  );
  assert.deepEqual((await find({ q: 'АЛЕНА' })).counts, {
    agent: 0,
    agency: 0,
  });
  const publishedIds = await sitemapIds();
  const agencyId = visible.items[0]!.id;
  assert.ok(!publishedIds.includes(agentProfile));
  assert.ok(publishedIds.includes(agencyId));
  await db.query('UPDATE organizations SET active=false WHERE id=$1', [org]);
  assert.ok(!(await sitemapIds()).includes(agencyId));
  assert.equal(
    (await fetch(base + 'professionals/' + agentProfile)).status,
    404,
  );
  assert.equal(
    (await fetch(base + 'professionals/' + agentProfile + '/reviews')).status,
    404,
  );

  type EditableProfile = {
    id: string;
    profileVersion: string;
    name: string;
    nameParts: {
      lastName: string;
      firstName: string;
      middleName: string | null;
    } | null;
    regionCodes: string[];
    about: string;
    published: boolean;
    experienceYears?: number | null;
  };
  async function updated(route: string, secret: string, body: object) {
    const response = await save(route, secret, body);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json() as Promise<EditableProfile>;
  }
  async function own(route: string, secret: string) {
    const response = await fetch(base + route, {
      headers: { Authorization: 'Bearer ' + secret },
    });
    assert.equal(response.status, 200);
    return ((await response.json()) as { profile: EditableProfile | null })
      .profile;
  }
  async function publicationTime(id: string) {
    return (
      await db.query<{ timestamp: string | null }>(
        'SELECT published_at::text AS timestamp FROM public_professional_profiles WHERE id=$1',
        [id],
      )
    ).rows[0]!.timestamp;
  }
  async function waitForWriteLock(pid: number, relation: string) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const { rowCount } = await db.query(
        `SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))
         AND strpos(query,$2) > 0`,
        [pid, relation],
      );
      if (rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    assert.fail('Profile request did not reach the contested row');
  }

  await t.test(
    'agent name parts, explicit publication and existing approval rules',
    async () => {
      const editor = await account('agent');
      const publication = personal + '/publication';
      assert.equal(await own(personal, editor.secret), null);
      assert.equal(
        (await save(publication, editor.secret, { published: true })).status,
        404,
      );
      assert.equal(
        (await save(publication, '', { published: true })).status,
        401,
      );
      assert.equal(
        (await save(publication, manager.secret, { published: false })).status,
        403,
      );
      assert.equal(
        (
          await save(publication, editor.secret, {
            published: true,
            name: 'Unexpected',
          })
        ).status,
        400,
      );

      assert.equal((await own(personal, agent.secret))?.nameParts, null);
      for (const invalid of [
        { lastName: '  ', firstName: 'Имя' },
        { lastName: 'Д'.repeat(61), firstName: 'Имя' },
        { lastName: 'Д'.repeat(60), firstName: 'И'.repeat(60) },
      ])
        assert.equal(
          (
            await save(personal, editor.secret, {
              nameParts: invalid,
              regionCodes: [],
            })
          ).status,
          400,
        );

      await db.query(
        "UPDATE users SET registration_approval_state='pending' WHERE id=$1",
        [editor.id],
      );
      const draft = await updated(personal, editor.secret, {
        nameParts: { lastName: '  Тестов ', firstName: ' Агент ' },
        regionCodes: [],
      });
      const nameParts = {
        lastName: 'Тестов',
        firstName: 'Агент',
        middleName: null,
      };
      assert.equal(draft.published, false);
      assert.equal(draft.name, 'Тестов Агент');
      assert.deepEqual(draft.nameParts, nameParts);
      assert.deepEqual(await own(personal, editor.secret), draft);
      assert.equal(
        (await save(publication, editor.secret, { published: true })).status,
        403,
      );
      assert.equal(
        (
          await save(personal, editor.secret, {
            name: draft.name,
            regionCodes: ['moscow'],
            published: true,
          })
        ).status,
        403,
      );
      assert.equal(
        (await fetch(base + 'professionals/' + draft.id)).status,
        404,
      );

      await db.query(
        "UPDATE users SET registration_approval_state='approved' WHERE id=$1",
        [editor.id],
      );
      assert.equal(
        (await save(publication, editor.secret, { published: true })).status,
        400,
      );
      assert.equal(
        (
          await save(personal, editor.secret, {
            name: 'Другое имя',
            nameParts,
            regionCodes: ['moscow'],
          })
        ).status,
        400,
      );
      const stored = await updated(personal, editor.secret, {
        name: draft.name,
        nameParts,
        regionCodes: ['moscow'],
      });
      assert.equal(stored.published, false);
      await db.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
        editor.id,
      ]);
      assert.equal(
        (await save(publication, editor.secret, { published: true })).status,
        403,
      );
      await db.query('UPDATE users SET phone_verified_at=now() WHERE id=$1', [
        editor.id,
      ]);

      const published = await updated(publication, editor.secret, {
        published: true,
        expectedProfileVersion: stored.profileVersion,
        expectedImageId: null,
      });
      assert.match(published.profileVersion, /^[0-9a-f]{64}$/);
      assert.notEqual(published.profileVersion, stored.profileVersion);
      assert.deepEqual(published, {
        ...stored,
        published: true,
        visible: true,
        profileVersion: published.profileVersion,
      });
      const firstPublication = await publicationTime(draft.id);
      assert.ok(firstPublication);
      assert.deepEqual(
        await updated(publication, editor.secret, { published: true }),
        published,
      );
      assert.equal(await publicationTime(draft.id), firstPublication);
      const publicResponse = await fetch(base + 'professionals/' + draft.id);
      assert.equal(publicResponse.status, 200);
      const publicProfile = (await publicResponse.json()) as Record<
        string,
        unknown
      >;
      assert.equal(publicProfile.name, draft.name);
      assert.equal('nameParts' in publicProfile, false);
      assert.equal('profileVersion' in publicProfile, false);

      const sameName = await updated(personal, editor.secret, {
        name: draft.name,
        regionCodes: ['moscow'],
        about: 'Описание',
      });
      assert.equal(sameName.published, true);
      assert.equal(sameName.about, 'Описание');
      assert.deepEqual(sameName.nameParts, nameParts);
      assert.equal(await publicationTime(draft.id), firstPublication);
      assert.equal(
        (
          await save(personal, editor.secret, {
            name: 'Несохранённое имя',
            regionCodes: [],
          })
        ).status,
        400,
      );
      assert.deepEqual(await own(personal, editor.secret), sameName);
      const legacyChanged = await updated(personal, editor.secret, {
        name: 'Новый псевдоним',
        regionCodes: ['moscow'],
      });
      assert.equal(legacyChanged.nameParts, null);
      assert.equal(legacyChanged.published, true);
      assert.equal(legacyChanged.id, draft.id);
      const hidden = await updated(publication, editor.secret, {
        published: false,
        expectedProfileVersion: legacyChanged.profileVersion,
      });
      assert.match(hidden.profileVersion, /^[0-9a-f]{64}$/);
      assert.notEqual(hidden.profileVersion, legacyChanged.profileVersion);
      assert.deepEqual(hidden, {
        ...legacyChanged,
        published: false,
        visible: false,
        profileVersion: hidden.profileVersion,
      });
      assert.deepEqual(
        await updated(publication, editor.secret, { published: false }),
        hidden,
      );
      assert.equal(
        (await fetch(base + 'professionals/' + draft.id)).status,
        404,
      );
      for (const [parts, publicName] of [
        [
          {
            firstName: 'Анна',
            lastName: 'Соколова',
            middleName: 'Игоревна',
            publicStyle: 'initial',
          },
          'Анна С.',
        ],
        [{ firstName: 'Анна', lastName: null, publicStyle: 'first' }, 'Анна'],
      ] as const) {
        const saved = await updated(personal, editor.secret, {
          nameParts: parts,
          regionCodes: ['moscow'],
          published: true,
        });
        assert.equal(saved.name, publicName);
        assert.deepEqual(saved.nameParts, {
          firstName: parts.firstName,
          lastName: parts.lastName,
          middleName: 'middleName' in parts ? parts.middleName : null,
        });
        const visible = await fetch(base + 'professionals/' + draft.id);
        assert.equal(visible.status, 200);
        const item = (await visible.json()) as Record<string, unknown>;
        assert.equal(item.name, publicName);
        assert.equal('nameParts' in item, false);
      }
    },
  );

  await t.test(
    'agency save and publication share the live profile and region state across writers',
    async () => {
      const owner = await account('agency'),
        admin = await account('agent'),
        member = await account('agent');
      const organization = randomUUID();
      const route = personal + '/agency/' + organization;
      const publication = route + '/publication';
      const form = { name: 'Тестовое агентство', regionCodes: ['moscow'] };
      await db.query(
        "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Separate agency','agency',$2)",
        [organization, owner.id],
      );
      await db.query(
        `INSERT INTO memberships(organization_id,user_id,role)
       VALUES($1,$2,'owner'),($1,$3,'admin'),($1,$4,'member')`,
        [organization, owner.id, admin.id, member.id],
      );
      assert.equal(
        (await save(publication, owner.secret, { published: true })).status,
        404,
      );
      assert.equal(
        (await save(publication, member.secret, { published: true })).status,
        403,
      );
      assert.equal(
        (await save(publication, manager.secret, { published: false })).status,
        403,
      );
      assert.equal(
        (
          await save(route, owner.secret, {
            ...form,
            nameParts: { lastName: 'А', firstName: 'Б' },
          })
        ).status,
        400,
      );
      const draft = await updated(route, owner.secret, form);
      assert.equal(draft.published, false);
      assert.equal(draft.nameParts, null);

      const holding = await db.connect();
      let publishWhileSaving: Promise<Response> | undefined;
      try {
        // Hold the final image write open until publication waits on this row.
        await holding.query('BEGIN');
        const writer = await holding.query<{ pid: number }>(
          'UPDATE public_professional_profiles SET image_id=$2 WHERE id=$1 RETURNING pg_backend_pid() AS pid',
          [draft.id, randomUUID()],
        );
        publishWhileSaving = save(publication, admin.secret, {
          published: true,
          expectedProfileVersion: draft.profileVersion,
          expectedImageId: null,
        });
        await waitForWriteLock(
          writer.rows[0]!.pid,
          'public_professional_profiles',
        );
        await holding.query('COMMIT');
        const conflict = await publishWhileSaving;
        assert.equal(conflict.status, 409);
        const body = (await conflict.json()) as { code: string };
        assert.equal(body.code, 'professional_profile_changed');
        assert.equal(await publicationTime(draft.id), null);
        await holding.query(
          'UPDATE public_professional_profiles SET image_id=NULL WHERE id=$1',
          [draft.id],
        );

        await holding.query('BEGIN');
        await holding.query(
          'SELECT id FROM public_professional_profiles WHERE id=$1 FOR UPDATE',
          [draft.id],
        );
        await holding.query(
          'DELETE FROM public_professional_regions WHERE profile_id=$1',
          [draft.id],
        );
        const { rows } = await holding.query<{ pid: number }>(
          'SELECT pg_backend_pid() AS pid',
        );
        publishWhileSaving = save(publication, admin.secret, {
          published: true,
        });
        await waitForWriteLock(rows[0]!.pid, 'public_professional_profiles');
        await holding.query('COMMIT');
        assert.equal((await publishWhileSaving).status, 400);
      } finally {
        await holding.query('ROLLBACK');
        holding.release();
        await publishWhileSaving?.catch(() => undefined);
      }
      assert.equal((await own(route, owner.secret))?.published, false);
      assert.deepEqual((await own(route, owner.secret))?.regionCodes, []);
      await updated(route, owner.secret, form);

      const simultaneous = await Promise.all([
        updated(publication, admin.secret, { published: true }),
        updated(route, owner.secret, { ...form, about: 'Описание агентства' }),
      ]);
      assert.equal(simultaneous[0].published, true);
      assert.equal(simultaneous[1].about, 'Описание агентства');
      const after = await own(route, owner.secret);
      assert.equal(after?.published, true);
      assert.equal(after?.about, 'Описание агентства');
      assert.equal(
        (await fetch(base + 'professionals/' + draft.id)).status,
        200,
      );
      const invitation = await db.connect();
      let hideWhileAccepting: Promise<Response> | undefined;
      try {
        await invitation.query('BEGIN');
        await invitation.query(
          'SELECT id FROM organizations WHERE id=$1 FOR UPDATE',
          [organization],
        );
        const { rows } = await invitation.query<{ pid: number }>(
          'SELECT pg_backend_pid() AS pid',
        );
        hideWhileAccepting = save(publication, owner.secret, {
          published: false,
        });
        await waitForWriteLock(rows[0]!.pid, 'organizations');
        // Invitation acceptance locks its inviter while holding the organization.
        assert.equal(
          (
            await invitation.query(
              'SELECT id FROM users WHERE id=$1 FOR SHARE NOWAIT',
              [owner.id],
            )
          ).rowCount,
          1,
        );
        await invitation.query('COMMIT');
        assert.equal((await hideWhileAccepting).status, 200);
      } finally {
        await invitation.query('ROLLBACK');
        invitation.release();
        await hideWhileAccepting?.catch(() => undefined);
      }
      assert.equal(
        (await fetch(base + 'professionals/' + draft.id)).status,
        404,
      );
    },
  );

  await t.test(
    'public agency teams count only visible agents and expose public affiliations',
    async () => {
      async function agencyFixture(name: string, published: boolean) {
        const owner = await account('agency');
        const organization = randomUUID();
        await db.query(
          "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Internal name','agency',$2)",
          [organization, owner.id],
        );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
          [organization, owner.id],
        );
        const publishedProfile = await updated(
          personal + '/agency/' + organization,
          owner.secret,
          {
            name,
            regionCodes: ['moscow', 'moscow_oblast'],
            published,
          },
        );
        return { organization, profileId: publishedProfile.id, name };
      }
      const agency = await agencyFixture('Фирма Экран', true);
      const otherAgency = await agencyFixture('Фирма Спектр', true);
      const privateAgency = await agencyFixture('Черновик агентства', false);
      function teamUrl(id: string) {
        return base + 'professionals/' + id + '/team';
      }
      type Team = {
        items: {
          id: string;
          name: string;
          kind: 'agent';
          imageId: string | null;
          rating: number | null;
          reviewCount: number;
          writtenReviewCount: number;
        }[];
        total: number;
        matched: number;
        page: number;
        hasMore: boolean;
      };
      async function team(params: Record<string, string> = {}) {
        const response = await fetch(
          teamUrl(agency.profileId) + '?' + new URLSearchParams(params),
        );
        assert.equal(response.status, 200);
        return response.json() as Promise<Team>;
      }
      assert.deepEqual(await team(), {
        items: [],
        total: 0,
        matched: 0,
        page: 1,
        hasMore: false,
      });

      async function member(
        name: string,
        organization = agency.organization,
        options: {
          published?: boolean;
          regions?: boolean;
          showRating?: boolean;
        } = {},
      ) {
        const editor = await account('agent');
        const [profile] = (
          await db.query<{ id: string }>(
            `INSERT INTO public_professional_profiles(agent_id,display_name,published_at,show_rating)
         VALUES($1,$2,CASE WHEN $3::boolean THEN now() END,$4) RETURNING id`,
            [
              editor.id,
              name,
              options.published ?? true,
              options.showRating ?? true,
            ],
          )
        ).rows;
        if (options.regions !== false)
          await db.query(
            "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow'),($1,'moscow_oblast')",
            [profile!.id],
          );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",
          [organization, editor.id],
        );
        return { userId: editor.id, profileId: profile!.id };
      }
      const featured = await member('Ёлкин Пётр');
      const noRating = await member('Куликова Нина', agency.organization, {
        showRating: false,
      });
      const literal = await member('Тест% Имя_');
      for (let i = 0; i < 10; i++) await member('Проверка ' + i);
      await member('Личный черновик', agency.organization, {
        published: false,
      });
      await member('Агент без региона', agency.organization, {
        regions: false,
      });
      await member('Агент другой фирмы', otherAgency.organization);
      const unverified = await member('Агент без телефона');
      await db.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
        unverified.userId,
      ]);
      const inactive = await member('Закрытая учётная запись');
      await db.query('UPDATE users SET active=false WHERE id=$1', [
        inactive.userId,
      ]);
      const unapproved = await member('Проверяется регистрация');
      await db.query(
        "UPDATE users SET registration_approval_state='pending' WHERE id=$1",
        [unapproved.userId],
      );
      const noMembership = await member('Бывший сотрудник');
      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [agency.organization, noMembership.userId],
      );

      await db.query(
        `INSERT INTO memberships(organization_id,user_id,role)
       VALUES($1,$3,'member'),($2,$3,'member')`,
        [otherAgency.organization, privateAgency.organization, featured.userId],
      );
      const staff = await account('admin');
      await db.query(
        `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,decided_at,decided_by) VALUES
        ($1,$3,'Fixtures',5,'Approved fixture','approved',now(),$5),
        ($1,$4,'Fixtures',1,'Pending fixture','pending',NULL,NULL),
           ($2,$3,'Fixtures',4,'','approved',now(),$5)`,
        [
          featured.profileId,
          noRating.profileId,
          manager.id,
          agent.id,
          staff.id,
        ],
      );

      const first = await team(),
        second = await team({ page: '2' });
      assert.equal(first.total, 13);
      assert.equal(first.matched, 13);
      assert.equal(first.hasMore, true);
      assert.equal(first.items.length, 12);
      assert.equal(second.page, 2);
      assert.equal(second.hasMore, false);
      assert.equal(second.items.length, 1);
      assert.equal(
        new Set([...first.items, ...second.items].map(({ id }) => id)).size,
        13,
      );
      assert.deepEqual(await team({ page: '2' }), second);
      assert.deepEqual(await team({ page: '3' }), {
        items: [],
        total: 13,
        matched: 13,
        page: 3,
        hasMore: false,
      });

      const found = await team({ q: '  пЕТР\tелКИН  ' });
      assert.deepEqual(found, {
        items: [
          {
            id: featured.profileId,
            name: 'Ёлкин Пётр',
            kind: 'agent',
            imageId: null,
            rating: 5,
            reviewCount: 1,
            writtenReviewCount: 1,
          },
        ],
        total: 13,
        matched: 1,
        page: 1,
        hasMore: false,
      });
      assert.deepEqual(
        (await team({ q: '_ %' })).items.map(({ id }) => id),
        [literal.profileId],
      );
      assert.deepEqual(await team({ q: 'Нет такого имени' }), {
        items: [],
        total: 13,
        matched: 0,
        page: 1,
        hasMore: false,
      });
      const hiddenRating = (await team({ q: 'нина' })).items[0];
      assert.equal(hiddenRating?.rating, null);
      assert.equal(hiddenRating?.reviewCount, 0);
      assert.equal(hiddenRating?.writtenReviewCount, 0);
      for (const id of [
        featured.profileId,
        privateAgency.profileId,
        agency.organization,
        randomUUID(),
      ])
        assert.equal((await fetch(teamUrl(id))).status, 404);
      for (const input of ['?page=0', '?q=%00', '?q=' + 'x'.repeat(101)])
        assert.equal(
          (await fetch(teamUrl(agency.profileId) + input)).status,
          400,
        );

      async function affiliations(id: string) {
        const response = await fetch(base + 'professionals/' + id);
        assert.equal(response.status, 200);
        return (
          (await response.json()) as {
            agencies: { id: string; name: string }[];
          }
        ).agencies;
      }
      assert.deepEqual(await affiliations(agency.profileId), []);
      assert.deepEqual(await affiliations(featured.profileId), [
        { id: otherAgency.profileId, name: otherAgency.name },
        { id: agency.profileId, name: agency.name },
      ]);
      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [agency.organization, featured.userId],
      );
      assert.deepEqual(await affiliations(featured.profileId), [
        { id: otherAgency.profileId, name: otherAgency.name },
      ]);
      assert.deepEqual(await team({ q: 'Ёлкин' }), {
        items: [],
        total: 12,
        matched: 0,
        page: 1,
        hasMore: false,
      });
      await db.query('UPDATE organizations SET active=false WHERE id=$1', [
        otherAgency.organization,
      ]);
      assert.deepEqual(await affiliations(featured.profileId), []);
      assert.equal((await fetch(teamUrl(otherAgency.profileId))).status, 404);
    },
  );

  await t.test(
    'ratings without text contribute to reputation but only written reviews are paginated publicly',
    async () => {
      const owner = await account('agent');
      const reviewer = await account('buyer');
      const writer = await account('buyer');
      const moderator = await account('admin');
      const appealModerator = await account('admin');
      const profile = await updated(personal, owner.secret, {
        name: 'Профиль для оценки',
        regionCodes: ['moscow'],
        published: true,
      });
      const api = base + '../';
      const publicProfile = base + 'professionals/' + profile.id;
      const publicReviews = publicProfile + '/reviews';
      const ownerReviews = api + 'account/professional-reviews/' + profile.id;
      const queue = api + 'admin/professional-reviews';
      const appealQueue = api + 'admin/professional-review-appeals';
      type ReviewPage = {
        items: {
          id: string;
          text: string;
          ownerReply?: unknown;
          appeal?: { state: string };
        }[];
        reviewCount: number;
        writtenReviewCount: number;
        rating: number | null;
        page: number;
        hasMore: boolean;
      };
      async function request(
        url: string,
        method = 'GET',
        secret?: string,
        body?: object,
      ) {
        return fetch(url, {
          method,
          headers: {
            ...(secret && { Authorization: 'Bearer ' + secret }),
            ...(body && { 'Content-Type': 'application/json' }),
          },
          ...(body && { body: JSON.stringify(body) }),
        });
      }
      async function responseData<T>(response: Response, status = 200) {
        assert.equal(response.status, status);
        return response.json() as Promise<T>;
      }
      async function getReviews(page = 1) {
        return responseData<ReviewPage>(
          await request(publicReviews + '?page=' + page),
        );
      }
      const submit = (body: object, secret?: string) =>
        request(publicReviews, 'POST', secret, body);
      const initial = await getReviews();
      assert.deepEqual(initial, {
        items: [],
        reviewCount: 0,
        writtenReviewCount: 0,
        rating: null,
        page: 1,
        hasMore: false,
      });
      assert.equal((await submit({ rating: 4 })).status, 401);
      assert.equal((await submit({ rating: 4 }, owner.secret)).status, 403);
      for (const text of [null, 'x'.repeat(2001), '\0'])
        assert.equal(
          (await submit({ rating: 4, text }, reviewer.secret)).status,
          400,
        );
      const rating = await responseData<{ id: string; state: string }>(
        await submit({ rating: 4 }, reviewer.secret),
        201,
      );
      assert.equal(rating.state, 'pending');
      for (const text of ['', ' \t\n  '])
        assert.deepEqual(
          await responseData(
            await submit({ rating: 4, text }, reviewer.secret),
            201,
          ),
          rating,
        );
      assert.equal((await submit({ rating: 1 }, reviewer.secret)).status, 409);
      assert.equal(
        (await submit({ rating: 4, text: 'Другой ответ' }, reviewer.secret))
          .status,
        409,
      );
      const pending = await responseData<ReviewPage>(
        await request(queue, 'GET', moderator.secret),
      );
      assert.equal(pending.items.find(({ id }) => id === rating.id)?.text, '');
      assert.deepEqual(await getReviews(), initial);
      const ratingPath = ownerReviews + '/' + rating.id;
      assert.equal(
        (await request(ratingPath, 'GET', owner.secret)).status,
        404,
      );
      const written = await responseData<{ id: string }>(
        await submit({ rating: 2, text: ' Написал отзыв. ' }, writer.secret),
        201,
      );
      const approve = (id: string) =>
        request(queue + '/' + id + '/decision', 'POST', moderator.secret, {
          decision: 'approve',
        });
      assert.equal((await approve(rating.id)).status, 200);
      assert.equal((await approve(rating.id)).status, 200);
      const onlyRating = await getReviews();
      assert.deepEqual(onlyRating, { ...initial, rating: 4, reviewCount: 1 });
      assert.equal((await approve(written.id)).status, 200);
      const mixed = await getReviews();
      assert.equal(mixed.rating, 3);
      assert.equal(mixed.reviewCount, 2);
      assert.equal(mixed.writtenReviewCount, 1);
      assert.deepEqual(
        mixed.items.map(({ id, text }) => ({ id, text })),
        [{ id: written.id, text: 'Написал отзыв.' }],
      );
      const card = (await find({ kind: 'agent', q: profile.name })).items[0];
      assert.equal(card?.reviewCount, 2);
      assert.equal(card?.writtenReviewCount, 1);
      for (const response of [
        await request(publicProfile),
        await request(base + personal, 'GET', owner.secret),
      ]) {
        const data = await responseData<ReviewPage & { profile?: ReviewPage }>(
          response,
        );
        const summary = data.profile ?? data;
        assert.equal(summary.rating, 3);
        assert.equal(summary.reviewCount, 2);
        assert.equal(summary.writtenReviewCount, 1);
      }

      const mine = await responseData<ReviewPage>(
        await request(ownerReviews, 'GET', owner.secret),
      );
      assert.equal(mine.reviewCount, 2);
      assert.equal(mine.writtenReviewCount, 1);
      const ratingEntry = mine.items.find(({ id }) => id === rating.id)!;
      assert.equal(ratingEntry.text, '');
      assert.equal(ratingEntry.ownerReply, null);
      assert.equal(
        (await request(ratingPath, 'GET', reviewer.secret)).status,
        404,
      );
      assert.deepEqual(
        await responseData(await request(ratingPath, 'GET', owner.secret)),
        ratingEntry,
      );
      const reply = await request(
        ratingPath + '/reply',
        'PATCH',
        owner.secret,
        { text: 'Попытка ответа.', version: 0 },
      );
      assert.deepEqual(await responseData(reply, 409), {
        code: 'professional_review_text_required',
        message: 'Ответ доступен для отзывов с текстом.',
      });
      assert.equal(
        (
          await db.query(
            'SELECT 1 FROM professional_review_replies WHERE review_id=$1',
            [rating.id],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await request(ratingPath + '/appeal', 'POST', owner.secret, {
            reason: 'Оспариваю оценку.',
          })
        ).status,
        201,
      );
      const decisionPath = appealQueue + '/' + rating.id + '/decision';
      const removed = await responseData<ReviewPage['items'][number]>(
        await request(decisionPath, 'POST', appealModerator.secret, {
          decision: 'remove',
          explanation: 'Подтверждена причина обращения.',
        }),
      );
      assert.equal(removed.text, '');
      assert.equal(removed.appeal?.state, 'removed');
      assert.deepEqual(
        await responseData(
          await submit({ rating: 4, text: ' ' }, reviewer.secret),
          201,
        ),
        { id: rating.id, state: 'rejected' },
      );
      const afterRemoval = await getReviews();
      assert.equal(afterRemoval.rating, 2);
      assert.equal(afterRemoval.reviewCount, 1);
      assert.equal(afterRemoval.writtenReviewCount, 1);
      assert.deepEqual(afterRemoval.items, mixed.items);

      async function seedApproved(text: string) {
        const author = await account('buyer');
        await db.query(
          `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,decided_at,decided_by)
         VALUES($1,$2,'Автор теста',4,$3,'approved',now(),$4)`,
          [profile.id, author.id, text, moderator.id],
        );
      }
      for (let i = 0; i < 9; i++) await seedApproved('Текстовый отзыв ' + i);
      await seedApproved('');
      await seedApproved('');
      const tenWritten = await getReviews();
      assert.equal(tenWritten.reviewCount, 12);
      assert.equal(tenWritten.writtenReviewCount, 10);
      assert.equal(tenWritten.items.length, 10);
      assert.equal(tenWritten.hasMore, false);
      await seedApproved('Ещё один письменный отзыв');
      const [first, second] = await Promise.all([getReviews(), getReviews(2)]);
      assert.equal(first.reviewCount, 13);
      assert.equal(first.writtenReviewCount, 11);
      assert.equal(first.hasMore, true);
      assert.equal(second.hasMore, false);
      assert.equal(second.items.length, 1);
      assert.equal(
        new Set([...first.items, ...second.items].map(({ id }) => id)).size,
        11,
      );
      assert.ok(
        [...first.items, ...second.items].every(({ text }) => text.length > 0),
      );

      const docs = await responseData<{
        paths: Record<
          string,
          {
            post: {
              requestBody: {
                content: {
                  'application/json': { schema: { required: string[] } };
                };
              };
            };
            get: {
              responses: Record<
                string,
                {
                  content: {
                    'application/json': { schema: { required: string[] } };
                  };
                }
              >;
            };
          }
        >;
      }>(await request(api + 'openapi.json'));
      const definition = docs.paths['/v1/search/professionals/{id}/reviews']!;
      assert.deepEqual(
        definition.post.requestBody.content['application/json'].schema.required,
        ['rating'],
      );
      assert.ok(
        definition.get.responses['200']!.content[
          'application/json'
        ].schema.required.includes('writtenReviewCount'),
      );
    },
  );

  await t.test(
    'changing rating visibility masks all public totals but keeps written reviews and owner views',
    async () => {
      // Start the independent privacy scenario with its own local HTTP request window.
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      const personalOwner = await account('agent');
      const agencyOwner = await account('agency');
      const reviewer = await account('buyer');
      const writer = await account('buyer');
      const pendingAuthor = await account('buyer');
      const moderator = await account('admin');
      const organization = randomUUID();
      await db.query(
        "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Privacy fixture','agency',$2)",
        [organization, agencyOwner.id],
      );
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member')",
        [organization, agencyOwner.id, personalOwner.id],
      );
      const api = base + '../';
      const queue = api + 'admin/professional-reviews';
      const agentForm = {
        name: 'Рейтинг приватного агента',
        regionCodes: ['moscow'],
      };
      const agencyForm = {
        name: 'Рейтинг приватного агентства',
        regionCodes: ['moscow'],
      };
      const agencyRoute = personal + '/agency/' + organization;
      const personalProfile = await updated(personal, personalOwner.secret, {
        ...agentForm,
        published: true,
      });
      const agencyProfile = await updated(agencyRoute, agencyOwner.secret, {
        ...agencyForm,
        published: true,
      });
      type Scores = {
        rating: number | null;
        reviewCount: number;
        writtenReviewCount: number;
      };
      type ReviewPage = Scores & {
        items: { id: string; rating: number; text: string }[];
        hasMore: boolean;
      };
      async function request(
        url: string,
        method = 'GET',
        secret?: string,
        body?: object,
      ) {
        return fetch(url, {
          method,
          headers: {
            ...(secret && { Authorization: 'Bearer ' + secret }),
            ...(body && { 'Content-Type': 'application/json' }),
          },
          ...(body && { body: JSON.stringify(body) }),
        });
      }
      async function read<T>(response: Response, status = 200) {
        assert.equal(response.status, status);
        return response.json() as Promise<T>;
      }
      const full = { rating: 3, reviewCount: 2, writtenReviewCount: 1 };
      const masked = { rating: null, reviewCount: 1, writtenReviewCount: 1 };
      function assertScores(
        value: Scores,
        { rating, reviewCount, writtenReviewCount }: Scores,
      ) {
        assert.equal(value.rating, rating);
        assert.equal(value.reviewCount, reviewCount);
        assert.equal(value.writtenReviewCount, writtenReviewCount);
      }
      const listingId = randomUUID();
      await db.query(
        `WITH address AS (
           INSERT INTO addresses(formatted,locality,region_code,point)
           VALUES('Fixture','Москва','moscow',ST_SetSRID(ST_MakePoint(37,55),4326)) RETURNING id
         ), property AS (
           INSERT INTO properties(created_by,category_code,address_id)
           SELECT $1,'apartment',id FROM address RETURNING id
         ), source AS (
           INSERT INTO listing_sources(kind,organization_id) VALUES('agency',$2) RETURNING id
         )
         INSERT INTO listings(id,property_id,source_id,seller_id,organization_id,deal_type,price,title,status,published_at)
         SELECT $3,property.id,source.id,$1,$2,'sale',100,'Public author fixture','published',now()
         FROM property CROSS JOIN source`,
        [personalOwner.id, organization, listingId],
      );
      const emptyAuthors = await listingAuthors(listingId);
      assert.equal(emptyAuthors.length, 2);
      for (const author of emptyAuthors) {
        assert.equal(author.showRating, true);
        assertScores(author, {
          rating: null,
          reviewCount: 0,
          writtenReviewCount: 0,
        });
      }
      const teamPath = base + 'professionals/' + agencyProfile.id + '/team';
      async function checkTeam(scores: Scores) {
        const team = await read<{ items: (Scores & { id: string })[] }>(
          await request(teamPath),
        );
        assert.equal(team.items.length, 1);
        assert.equal(team.items[0]?.id, personalProfile.id);
        assertScores(team.items[0]!, scores);
      }
      for (const { profile, owner, route, kind, form } of [
        {
          profile: personalProfile,
          owner: personalOwner,
          route: personal,
          kind: 'agent',
          form: agentForm,
        },
        {
          profile: agencyProfile,
          owner: agencyOwner,
          route: agencyRoute,
          kind: 'agency',
          form: agencyForm,
        },
      ] as const) {
        const detail = base + 'professionals/' + profile.id;
        const reviewPath = detail + '/reviews';
        const rating = await read<{ id: string }>(
          await request(reviewPath, 'POST', reviewer.secret, { rating: 4 }),
          201,
        );
        const written = await read<{ id: string }>(
          await request(reviewPath, 'POST', writer.secret, {
            rating: 2,
            text: 'Текст доступен публично.',
          }),
          201,
        );
        for (const id of [rating.id, written.id])
          assert.equal(
            (
              await request(
                queue + '/' + id + '/decision',
                'POST',
                moderator.secret,
                { decision: 'approve' },
              )
            ).status,
            200,
          );
        const pending = await read<{ id: string }>(
          await request(reviewPath, 'POST', pendingAuthor.secret, {
            rating: 5,
          }),
          201,
        );

        for (const visible of [true, false, true]) {
          await updated(route, owner.secret, { ...form, showRating: visible });
          const scores = visible ? full : masked;
          const [publicDetail, reviews, signedInPublic, mine, ownership] =
            await Promise.all([
              request(detail).then((response) => read<Scores>(response)),
              request(reviewPath).then((response) =>
                read<ReviewPage>(response),
              ),
              request(reviewPath, 'GET', moderator.secret).then((response) =>
                read<ReviewPage>(response),
              ),
              request(base + route, 'GET', owner.secret).then((response) =>
                read<{ profile: Scores }>(response),
              ),
              request(
                api + 'account/professional-reviews/' + profile.id,
                'GET',
                owner.secret,
              ).then((response) => read<ReviewPage>(response)),
            ]);
          assertScores(publicDetail, scores);
          const author = (await listingAuthors(listingId)).find(
            ({ id }) => id === profile.id,
          );
          assert.ok(author);
          assert.equal(author.showRating, visible);
          assertScores(author, publicDetail);
          assertScores(reviews, scores);
          assertScores(signedInPublic, scores);
          const directory = (await find({ kind, q: profile.name })).items[0];
          assert.equal(directory?.id, profile.id);
          assert.deepEqual(
            {
              rating: directory?.rating,
              reviewCount: directory?.reviewCount,
              writtenReviewCount: directory?.writtenReviewCount,
            },
            scores,
          );
          assert.equal(reviews.hasMore, false);
          assert.equal(reviews.items.length, 1);
          assert.equal(reviews.items[0]?.id, written.id);
          assert.equal(reviews.items[0]?.rating, 2);
          assert.equal(reviews.items[0]?.text, 'Текст доступен публично.');
          assertScores(mine.profile, full);
          assertScores(ownership, full);
          assert.ok(
            ownership.items.some(
              (item) =>
                item.id === rating.id && item.rating === 4 && item.text === '',
            ),
          );
          if (kind === 'agent') await checkTeam(scores);
          if (!visible) {
            const staff = await read<ReviewPage>(
              await request(queue, 'GET', moderator.secret),
            );
            assert.ok(
              staff.items.some(
                (item) =>
                  item.id === pending.id &&
                  item.rating === 5 &&
                  item.text === '',
              ),
            );
          }
        }
      }
      for (let i = 0; i < 10; i++) {
        const author = await account('buyer');
        await db.query(
          `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,decided_at,decided_by)
         VALUES($1,$2,'Автор теста',4,$3,'approved',now(),$4)`,
          [
            personalProfile.id,
            author.id,
            'Дополнительный отзыв ' + i,
            moderator.id,
          ],
        );
      }
      await updated(personal, personalOwner.secret, {
        ...agentForm,
        showRating: false,
      });
      const [pageOne, pageTwo] = await Promise.all(
        [1, 2].map((page) =>
          request(
            base +
              'professionals/' +
              personalProfile.id +
              '/reviews?page=' +
              page,
          ).then((response) => read<ReviewPage>(response)),
        ),
      );
      for (const page of [pageOne!, pageTwo!])
        assertScores(page, {
          rating: null,
          reviewCount: 11,
          writtenReviewCount: 11,
        });
      assert.equal(pageOne!.hasMore, true);
      assert.equal(pageOne!.items.length, 10);
      assert.equal(pageTwo!.hasMore, false);
      assert.equal(pageTwo!.items.length, 1);
      assert.equal(
        new Set([...pageOne!.items, ...pageTwo!.items].map(({ id }) => id))
          .size,
        11,
      );

      type Schema = {
        properties: Record<string, Schema>;
        items?: Schema;
        description?: string;
      };
      const docs = await read<{
        paths: Record<
          string,
          {
            get: {
              responses: Record<
                string,
                { content: { 'application/json': { schema: Schema } } }
              >;
            };
          }
        >;
      }>(await request(api + 'openapi.json'));
      const schema = (path: string) =>
        docs.paths[path]!.get.responses['200']!.content['application/json']
          .schema;
      const authorSchema = schema('/v1/listings/{id}/public').properties
        .professionals!.items!;
      assert.ok(authorSchema.properties.showRating);
      assert.ok(authorSchema.properties.activeListings);
      assert.ok(authorSchema.properties.writtenReviewCount);
      for (const item of [
        authorSchema,
        schema('/v1/search/professionals'),
        schema('/v1/search/professionals/{id}'),
        schema('/v1/search/professionals/{id}/team'),
        schema('/v1/search/professionals/{id}/reviews'),
      ].map((item) =>
        item.properties.rating ? item : item.properties.items!.items!,
      )) {
        assert.match(
          item.properties.rating?.description ?? '',
          /null when the profile hides/,
        );
        assert.match(
          item.properties.reviewCount?.description ?? '',
          /only written reviews when/,
        );
      }
      assert.doesNotMatch(
        schema('/v1/account/professional-reviews/{profileId}').properties
          .reviewCount?.description ?? '',
        /only written reviews when/,
      );
    },
  );

  await t.test(
    'agency filtering follows public profiles and active membership across regions',
    async () => {
      // Earlier independent HTTP scenarios share this loopback address in the test database.
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      async function agencyFixture(
        name: string,
        regionCodes = ['moscow', 'moscow_oblast'],
        published = true,
      ) {
        const organization = randomUUID();
        const id = randomUUID();
        await db.query(
          "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Internal organization','agency',$2)",
          [organization, manager.id],
        );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
          [organization, manager.id],
        );
        await db.query(
          'INSERT INTO public_professional_profiles(id,agency_id,display_name,published_at) VALUES($1,$2,$3,CASE WHEN $4::boolean THEN now() END)',
          [id, organization, name, published],
        );
        await db.query(
          'INSERT INTO public_professional_regions(profile_id,region_code) SELECT $1,unnest($2::text[])',
          [id, regionCodes],
        );
        return { organization, id, name };
      }
      async function agentFixture(
        name: string,
        organization: string,
        options: { activeMembership?: boolean; published?: boolean } = {},
      ) {
        const actor = await account('agent');
        const id = randomUUID();
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role,active) VALUES($1,$2,'member',$3)",
          [organization, actor.id, options.activeMembership ?? true],
        );
        await db.query(
          `INSERT INTO public_professional_profiles(id,agent_id,display_name,published_at,services,specializations)
           VALUES($1,$2,$3,CASE WHEN $4::boolean THEN now() END,ARRAY['sell'],ARRAY['secondary'])`,
          [id, actor.id, name, options.published ?? true],
        );
        await db.query(
          "INSERT INTO public_professional_regions(profile_id,region_code,district_names) VALUES($1,'moscow',ARRAY['Центральный']),($1,'moscow_oblast','{}')",
          [id],
        );
        return { id, user: actor.id };
      }
      const selected = await agencyFixture('Фильтр Ёлка', ['moscow_oblast']);
      const unrelated = await agencyFixture('Фильтр Клён');
      const hidden = await agencyFixture('Фильтр Закрытое', ['moscow'], false);
      const inactive = await agencyFixture('Фильтр Неактивное');
      await db.query('UPDATE organizations SET active=false WHERE id=$1', [
        inactive.organization,
      ]);
      const member = await agentFixture(
        'Проверочный Ёлкин',
        selected.organization,
      );
      const otherMember = await agentFixture(
        'Проверочный Разный',
        selected.organization,
      );
      for (let i = 0; i < 11; i++)
        await agentFixture('Проверочная строка ' + i, selected.organization);
      await agentFixture('Проверочный Чужой', unrelated.organization);
      await agentFixture('Проверочный Бывший', selected.organization, {
        activeMembership: false,
      });
      await agentFixture('Проверочный Закрытый', selected.organization, {
        published: false,
      });
      const unverified = await agentFixture(
        'Проверочный Без телефона',
        selected.organization,
      );
      await db.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
        unverified.user,
      ]);
      const hiddenMember = await agentFixture(
        'Проверочный Закрытое агентство',
        hidden.organization,
      );
      await agentFixture(
        'Проверочный Неактивное агентство',
        inactive.organization,
      );

      const baseline = await find({ kind: 'agent' });
      const [first, second] = await Promise.all(
        ['1', '2'].map((page) =>
          find({ kind: 'agent', agency: selected.id, page }),
        ),
      );
      assert.deepEqual(first!.agencyFilter, {
        id: selected.id,
        name: selected.name,
      });
      assert.equal(first!.counts.agent, 13);
      assert.equal(first!.counts.agency, baseline.counts.agency);
      assert.equal(first!.hasMore, true);
      assert.equal(first!.items.length, 12);
      assert.equal(second!.hasMore, false);
      assert.equal(second!.items.length, 1);
      const ids = new Set(
        [...first!.items, ...second!.items].map(({ id }) => id),
      );
      assert.equal(ids.size, 13);
      assert.ok(ids.has(member.id) && ids.has(otherMember.id));
      assert.equal(ids.has(hiddenMember.id), false);
      const common = {
        kind: 'agent',
        q: 'елКИН',
        service: 'sell',
        specialization: 'secondary',
        district: 'ЦЕНТР',
      };
      const overlapped = await find({ ...common, agency: selected.id });
      assert.deepEqual(
        overlapped.items.map(({ id }) => id),
        [member.id],
      );
      assert.equal(
        overlapped.counts.agency,
        (await find(common)).counts.agency,
      );
      assert.equal(
        (
          await find({
            ...common,
            agency: selected.id,
            regionCode: 'moscow_oblast',
          })
        ).counts.agent,
        0,
      );

      for (const id of [
        hidden.id,
        inactive.id,
        selected.organization,
        member.id,
        randomUUID(),
      ]) {
        const unavailable = await find({ kind: 'agent', agency: id });
        assert.deepEqual(unavailable.items, []);
        assert.deepEqual(unavailable.counts, {
          agent: 0,
          agency: baseline.counts.agency,
        });
        assert.equal(unavailable.agencyFilter, null);
      }
      const otherModes: Record<string, string>[] = [{ kind: 'agency' }, {}];
      for (const query of otherModes) {
        const ignored = await find(query);
        assert.deepEqual(
          await find({ ...query, agency: 'not-a-uuid' }),
          ignored,
        );
        assert.deepEqual(
          await find({ ...query, agency: selected.id }),
          ignored,
        );
        assert.equal('agencyFilter' in ignored, false);
      }
      assert.equal(
        (await fetch(base + 'professionals?kind=agent&agency=not-a-uuid'))
          .status,
        400,
      );
      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [selected.organization, member.user],
      );
      const revoked = await find({
        kind: 'agent',
        agency: selected.id,
        q: 'Ёлкин',
      });
      assert.equal(revoked.counts.agent, 0);
      assert.deepEqual(revoked.agencyFilter, first!.agencyFilter);

      const optionsPath = base + 'professional-agency-options';
      async function options(query: Record<string, string>) {
        const response = await fetch(
          optionsPath + '?' + new URLSearchParams(query),
        );
        assert.equal(response.status, 200);
        return response.json() as Promise<{
          items: { id: string; name: string }[];
          hasMore: boolean;
        }>;
      }
      assert.deepEqual(await options({ q: 'ЕЛКа', regionCode: 'moscow' }), {
        items: [{ id: selected.id, name: selected.name }],
        hasMore: false,
      });
      assert.deepEqual(await options({ q: 'Фильтр' }), {
        items: [
          { id: selected.id, name: selected.name },
          { id: unrelated.id, name: unrelated.name },
        ],
        hasMore: false,
      });
      const expected: { id: string; name: string }[] = [];
      for (let i = 0; i < 13; i++) {
        const entry = await agencyFixture(
          'Опции для страницы ' + Math.floor(i / 2),
        );
        expected.push({ id: entry.id, name: entry.name });
      }
      expected.sort(
        (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
      assert.deepEqual(await options({ q: 'опции для страницы' }), {
        items: expected.slice(0, 12),
        hasMore: true,
      });
      assert.deepEqual(await options({ q: 'опции для страницы', page: '2' }), {
        items: expected.slice(12),
        hasMore: false,
      });
      assert.equal((await fetch(optionsPath + '?page=0')).status, 400);
      assert.equal((await fetch(optionsPath + '?q=%00')).status, 400);
    },
  );

  await t.test(
    'catalog excerpts use the newest approved written review and stay bounded and private',
    async () => {
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      const profileOwner = await account('agent');
      const emptyOwner = await account('agent');
      const moderator = await account('admin');
      const organization = randomUUID();
      const agent = randomUUID();
      const agency = randomUUID();
      const empty = randomUUID();
      await db.query(
        "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Internal excerpt fixture','agency',$2)",
        [organization, manager.id],
      );
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
        [organization, manager.id],
      );
      await db.query(
        `INSERT INTO public_professional_profiles(id,agent_id,agency_id,display_name,published_at,show_rating) VALUES
       ($1,$4,NULL,'Отрывок Агента',now(),false),($2,NULL,$5,'Отрывок Агентства',now(),false),
       ($3,$6,NULL,'Отрывок Без текста',now(),true)`,
        [agent, agency, empty, profileOwner.id, organization, emptyOwner.id],
      );
      await db.query(
        "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow'),($2,'moscow'),($3,'moscow')",
        [agent, agency, empty],
      );
      const authorName = 'Имя автора из закрытой проекции';
      async function addReview(
        profile: string,
        text: string,
        hour: number,
        state = 'approved',
        id = randomUUID(),
      ) {
        const author = await account('buyer');
        await db.query(
          `INSERT INTO professional_reviews(id,profile_id,author_id,author_name,rating,body,state,created_at,decided_at,decided_by)
         VALUES($1,$2,$3,$4,4,$5,$6,$7,CASE WHEN $6='pending' THEN NULL ELSE now() END,
          CASE WHEN $6='pending' THEN NULL ELSE $8::uuid END)`,
          [
            id,
            profile,
            author.id,
            authorName,
            text,
            state,
            new Date(Date.UTC(2026, 2, 1, hour)),
            moderator.id,
          ],
        );
        return id;
      }
      const lowId = '11111111-1111-4111-8111-111111111111';
      const highId = '22222222-2222-4222-8222-222222222222';
      const exact = 'é'.repeat(160);
      const longBody =
        '  Первая\tстрока\r\nо\u00a0работе\n' +
        '🙂'.repeat(170) +
        ' Обрезанный остаток.';
      await addReview(agent, 'Более старый текст.', 8);
      await addReview(agent, exact, 10, 'approved', lowId);
      await addReview(agent, longBody, 10, 'approved', highId);
      await addReview(agent, 'Модерация ещё идёт.', 11, 'pending');
      await addReview(agent, 'Отклонённый текст.', 12, 'rejected');
      await addReview(agent, 'Снятый текст.', 13, 'removed');
      await addReview(agent, '', 14);
      await db.query(
        "INSERT INTO professional_review_replies(review_id,author_id,body) VALUES($1,$2,'Ответ автора профиля.')",
        [highId, profileOwner.id],
      );
      await addReview(
        agency,
        '  Видна\u1680команда.\u202fВсё\u2028понятно.  ',
        8,
      );
      await addReview(agency, '\t\u00a0\n', 9);
      await addReview(empty, '', 8);
      await addReview(empty, 'Пока закрыто.', 9, 'pending');

      const top = (await find({ kind: 'agent', q: 'Отрывок Агента' }))
        .items[0]!;
      const normalized =
        'Первая строка о работе ' + '🙂'.repeat(170) + ' Обрезанный остаток.';
      const expected = [...normalized].slice(0, 159).join('') + '…';
      assert.equal(top.id, agent);
      assert.equal(top.rating, null);
      assert.equal(top.reviewExcerpt, expected);
      assert.equal([...top.reviewExcerpt!].length, 160);
      const projection = JSON.stringify(top);
      for (const hidden of [
        highId,
        authorName,
        'Ответ автора профиля.',
        'Обрезанный остаток.',
        'Снятый текст.',
        'Отклонённый текст.',
      ])
        assert.equal(projection.includes(hidden), false);

      const list = await fetch(base + 'professionals/' + agent + '/reviews');
      assert.equal(list.status, 200);
      assert.equal(
        ((await list.json()) as { items: { id: string }[] }).items[0]?.id,
        highId,
      );
      assert.deepEqual((await find({ q: 'Отрывок Агента' })).items, [
        { id: agent, kind: 'agent', name: 'Отрывок Агента' },
      ]);
      const company = (await find({ kind: 'agency', q: 'Отрывок Агентства' }))
        .items[0]!;
      assert.equal(company.id, agency);
      assert.equal(company.rating, null);
      assert.equal(company.reviewExcerpt, 'Видна команда. Всё понятно.');
      assert.equal(
        (await find({ kind: 'agent', q: 'Отрывок Без текста' })).items[0]
          ?.reviewExcerpt,
        null,
      );

      await db.query(
        "UPDATE professional_reviews SET state='removed' WHERE id=$1",
        [highId],
      );
      assert.equal(
        (await find({ kind: 'agent', q: 'Отрывок Агента' })).items[0]
          ?.reviewExcerpt,
        exact,
      );

      const docs = await fetch(base + '../openapi.json');
      assert.equal(docs.status, 200);
      const document = (await docs.json()) as {
        paths: Record<
          string,
          {
            get: {
              responses: Record<
                string,
                {
                  content: {
                    'application/json': {
                      schema: {
                        properties: {
                          items: {
                            items: {
                              required: string[];
                              properties: Record<
                                string,
                                Record<string, unknown>
                              >;
                            };
                          };
                        };
                      };
                    };
                  };
                }
              >;
            };
          }
        >;
      };
      const item =
        document.paths['/v1/search/professionals']!.get.responses['200']!
          .content['application/json'].schema.properties.items.items;
      assert.equal(item.required.includes('reviewExcerpt'), false);
      assert.equal(item.properties.reviewExcerpt?.maxLength, 160);
      assert.equal(item.properties.reviewExcerpt?.nullable, true);
      assert.equal(item.required.includes('agencies'), false);
      assert.equal(item.required.includes('agencyCount'), false);
      assert.equal(item.properties.agencies?.maxItems, 2);
      assert.equal(item.properties.agencyCount?.minimum, 0);
    },
  );

  await t.test(
    'agent cards list two public agencies and count all affiliations',
    async () => {
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      const member = await account('agent');
      const independent = await account('agent');
      const memberProfile = randomUUID();
      const independentProfile = randomUUID();
      await db.query(
        `INSERT INTO public_professional_profiles(id,agent_id,display_name,published_at) VALUES
       ($1,$2,'Сверка связей Агент',now()),($3,$4,'Сверка связей Независимый',now())`,
        [memberProfile, member.id, independentProfile, independent.id],
      );
      await db.query(
        "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow'),($2,'moscow')",
        [memberProfile, independentProfile],
      );

      async function addAgency(
        name: string,
        options: {
          regions?: string[];
          published?: boolean;
          activeOrganization?: boolean;
          activeMembership?: boolean;
          kind?: 'agency' | 'developer';
        } = {},
      ) {
        const organization = randomUUID();
        const id = randomUUID();
        await db.query(
          "INSERT INTO organizations(id,name,kind,created_by,active) VALUES($1,'Internal affiliation',$2,$3,$4)",
          [
            organization,
            options.kind ?? 'agency',
            manager.id,
            options.activeOrganization ?? true,
          ],
        );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
          [organization, manager.id],
        );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role,active) VALUES($1,$2,'member',$3)",
          [organization, member.id, options.activeMembership ?? true],
        );
        await db.query(
          'INSERT INTO public_professional_profiles(id,agency_id,display_name,published_at) VALUES($1,$2,$3,CASE WHEN $4::boolean THEN now() END)',
          [id, organization, name, options.published ?? true],
        );
        await db.query(
          'INSERT INTO public_professional_regions(profile_id,region_code) SELECT $1,unnest($2::text[])',
          [id, options.regions ?? ['moscow', 'moscow_oblast']],
        );
        return { id, name, organization };
      }
      const alpha = await addAgency('Сверка связей Альфа');
      const otherAlpha = await addAgency('Сверка связей Альфа');
      const beta = await addAgency('Сверка связей Бета');
      const selected = await addAgency('Сверка связей Яхта', {
        regions: ['moscow_oblast'],
      });
      const hidden = await addAgency('Сверка связей Скрытый', {
        published: false,
      });
      const inactive = await addAgency('Сверка связей Неактивный', {
        activeOrganization: false,
      });
      const revoked = await addAgency('Сверка связей Ушедший', {
        activeMembership: false,
      });
      const developer = await addAgency('Сверка связей Девелопер', {
        kind: 'developer',
      });
      const noRegion = await addAgency('Сверка связей Без региона', {
        regions: [],
      });
      const expected = [alpha, otherAlpha, beta, selected]
        .map(({ id, name }) => ({ id, name }))
        .sort(
          (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
        );

      const query = { kind: 'agent', q: 'Сверка связей Агент' };
      const catalogue = await find(query);
      const agentCard = catalogue.items[0]!;
      assert.equal(agentCard.id, memberProfile);
      assert.deepEqual(agentCard.agencies, expected.slice(0, 2));
      assert.equal(agentCard.agencyCount, 4);
      const seeProfile = async (id: string) => {
        const response = await fetch(base + 'professionals/' + id);
        assert.equal(response.status, 200);
        return response.json() as Promise<{
          id: string;
          name: string;
          kind: string;
          agencies: { id: string; name: string }[];
        }>;
      };
      assert.deepEqual((await seeProfile(memberProfile)).agencies, expected);
      for (const link of agentCard.agencies!) {
        const linked = await seeProfile(link.id);
        assert.deepEqual(
          { id: linked.id, name: linked.name, kind: linked.kind },
          { ...link, kind: 'agency' },
        );
      }
      for (const excluded of [hidden, inactive, revoked, developer, noRegion])
        assert.equal(JSON.stringify(agentCard).includes(excluded.id), false);

      const filtered = await find({ ...query, agency: selected.id });
      assert.equal(filtered.items[0]?.id, memberProfile);
      assert.deepEqual(filtered.items[0]?.agencies, [
        { id: selected.id, name: selected.name },
        expected[0],
      ]);
      assert.equal(filtered.items[0]?.agencyCount, 4);
      assert.equal(filtered.counts.agency, catalogue.counts.agency);
      assert.equal(filtered.counts.agent, catalogue.counts.agent);
      const noAffiliation = (
        await find({ kind: 'agent', q: 'Сверка связей Независимый' })
      ).items[0]!;
      assert.equal(noAffiliation.id, independentProfile);
      assert.deepEqual(noAffiliation.agencies, []);
      assert.equal(noAffiliation.agencyCount, 0);
      assert.deepEqual((await seeProfile(independentProfile)).agencies, []);
      const agencyCard = (
        await find({
          kind: 'agency',
          q: selected.name,
          regionCode: 'moscow_oblast',
        })
      ).items[0]!;
      assert.equal(agencyCard.id, selected.id);
      assert.equal('agencies' in agencyCard, false);
      assert.equal('agencyCount' in agencyCard, false);
      assert.deepEqual((await find({ q: query.q })).items, [
        { id: memberProfile, kind: 'agent', name: query.q },
      ]);

      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [selected.organization, member.id],
      );
      const after = (await find(query)).items[0]!;
      assert.equal(after.agencyCount, 3);
      assert.deepEqual(after.agencies, expected.slice(0, 2));
      assert.deepEqual(
        (await seeProfile(memberProfile)).agencies,
        expected.filter(({ id }) => id !== selected.id),
      );
      assert.equal(
        (await find({ ...query, agency: selected.id })).items.length,
        0,
      );
    },
  );

  await t.test(
    'agent experience saves, survives omitted writes and clears through the public profile',
    async () => {
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      const editor = await account('agent');
      const form = {
        nameParts: { lastName: 'Иванов', firstName: 'Стаж' },
        regionCodes: ['moscow'],
      };
      const draft = await updated(personal, editor.secret, form);
      assert.equal(draft.experienceYears, null);
      assert.equal((await own(personal, editor.secret))?.experienceYears, null);
      for (const experienceYears of [-1, 81, 3.5, '7', true]) {
        assert.equal(
          (await save(personal, editor.secret, { ...form, experienceYears }))
            .status,
          400,
        );
      }
      const zero = await updated(personal, editor.secret, {
        ...form,
        experienceYears: 0,
      });
      assert.equal(zero.experienceYears, 0);
      assert.equal(
        (await fetch(base + 'professionals/' + draft.id)).status,
        404,
      );
      const published = await updated(
        personal + '/publication',
        editor.secret,
        { published: true },
      );
      assert.equal(published.experienceYears, 0);
      const query = { q: draft.name };
      assert.deepEqual((await find(query)).items, [
        { id: draft.id, name: draft.name, kind: 'agent' },
      ]);
      assert.equal(
        (await find({ kind: 'agent', ...query })).items[0]!.experienceYears,
        0,
      );
      async function publicProfile(id: string) {
        const response = await fetch(base + 'professionals/' + id);
        assert.equal(response.status, 200);
        return response.json() as Promise<Record<string, unknown>>;
      }
      assert.equal((await publicProfile(draft.id)).experienceYears, 0);
      const time = await publicationTime(draft.id);
      await Promise.all([
        updated(personal, editor.secret, { ...form, experienceYears: 80 }),
        updated(personal, editor.secret, {
          name: draft.name,
          regionCodes: ['moscow'],
          about: 'Обновлённое описание',
        }),
      ]);
      assert.equal((await own(personal, editor.secret))?.experienceYears, 80);
      assert.equal((await publicProfile(draft.id)).experienceYears, 80);
      assert.equal(await publicationTime(draft.id), time);
      const cleared = await updated(personal, editor.secret, {
        ...form,
        experienceYears: null,
      });
      assert.equal(cleared.experienceYears, null);
      assert.equal(
        (await find({ kind: 'agent', ...query })).items[0]!.experienceYears,
        null,
      );
      assert.equal((await publicProfile(draft.id)).experienceYears, null);

      await db.query('UPDATE organizations SET active=true WHERE id=$1', [org]);
      const company = await own(orgRoute, manager.secret);
      assert.ok(company);
      assert.equal(Object.hasOwn(company, 'experienceYears'), false);
      assert.equal(
        Object.hasOwn(await publicProfile(company.id), 'experienceYears'),
        false,
      );
      const [companyCard] = (await find({ kind: 'agency', q: company.name }))
        .items;
      assert.equal(companyCard?.id, company.id);
      assert.equal(Object.hasOwn(companyCard!, 'experienceYears'), false);
      for (const experienceYears of [null, 8]) {
        assert.equal(
          (
            await save(orgRoute, manager.secret, {
              name: company.name,
              regionCodes: company.regionCodes,
              experienceYears,
            })
          ).status,
          400,
        );
      }
      await assert.rejects(
        db.query(
          'UPDATE public_professional_profiles SET experience_years=1 WHERE id=$1',
          [company.id],
        ),
        /professional_agent_experience_years_check/,
      );
      await db.query('UPDATE organizations SET active=false WHERE id=$1', [
        org,
      ]);
      await updated(personal + '/publication', editor.secret, {
        published: false,
      });
    },
  );
});
