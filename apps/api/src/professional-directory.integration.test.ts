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
      [id, hash(secret), hash(token())],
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
        reviewExcerpt?: string | null;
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
  };
  assert.deepEqual(detail.districts, districts);
  assert.deepEqual(detail.specializations, ['secondary']);
  assert.equal(detail.publicInn, null);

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
    'both profile types list all active properties across page boundaries',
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
      for (const id of [agentProfile, agencyId]) {
        const pages = [];
        for (const page of [1, 2]) {
          const res = await fetch(
            base + 'professionals/' + id + '?regionCode=moscow&page=' + page,
          );
          assert.equal(res.status, 200);
          pages.push(
            (await res.json()) as {
              listingCount: number;
              listingPageCount: number;
              listings: { id: string }[];
            },
          );
        }
        assert.equal(pages[0]!.listingCount, 13);
        assert.equal(pages[0]!.listingPageCount, 2);
        assert.deepEqual(
          pages.map((x) => x.listings.length),
          [12, 1],
        );
        assert.deepEqual(
          pages.flatMap((x) => x.listings.map((item) => item.id)).sort(),
          offers.rows.map((x) => x.id).sort(),
        );
      }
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

  await t.test(
    'catalogue additions run on schema 097 and return only public data',
    async () => {
      const schema = await db.query<{ name: string }>(
        'SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1',
      );
      assert.match(schema.rows[0]!.name, /^097_/);
      await db.query(
        "UPDATE rate_limits SET reset_at=now()-interval '1 second' WHERE key='api:127.0.0.1'",
      );
      const featured = await account('agent');
      const unlinked = await account('agent');
      const moderator = await account('admin');
      async function addAgent(userId: string, name: string) {
        const id = randomUUID();
        await db.query(
          'INSERT INTO public_professional_profiles(id,agent_id,display_name,published_at) VALUES($1,$2,$3,now())',
          [id, userId, name],
        );
        await db.query(
          "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow')",
          [id],
        );
        return id;
      }
      const featuredId = await addAgent(featured.id, 'Release Featured');
      const unlinkedId = await addAgent(unlinked.id, 'Release Unlinked');
      async function addAgency(
        name: string,
        published = true,
        memberActive = true,
        agencyActive = true,
      ) {
        const id = randomUUID();
        const organizationId = randomUUID();
        await db.query(
          "INSERT INTO organizations(id,name,kind,created_by,active) VALUES($1,'Private organization identifier','agency',$2,$3)",
          [organizationId, manager.id, agencyActive],
        );
        await db.query(
          'INSERT INTO public_professional_profiles(id,agency_id,display_name,published_at) VALUES($1,$2,$3,CASE WHEN $4 THEN now() END)',
          [id, organizationId, name, published],
        );
        await db.query(
          "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow_oblast'),($1,'tatarstan')",
          [id],
        );
        await db.query(
          "INSERT INTO memberships(organization_id,user_id,role,active) VALUES($1,$2,'member',$3)",
          [organizationId, featured.id, memberActive],
        );
        return { id, name };
      }
      const alpha = await addAgency('Release Alfa');
      const beta = await addAgency('Release Bravo');
      const selected = await addAgency('Release Charlie');
      const hidden = await addAgency('Release Hidden', false);
      const former = await addAgency('Release Former', true, false);
      const disabled = await addAgency('Release Disabled', true, true, false);

      async function addReview(
        profileId: string,
        body: string,
        state: string,
        day: number,
      ) {
        const { id } = await account('buyer');
        await db.query(
          `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,created_at,decided_at,decided_by)
         VALUES($1,$2,'Private author identifier',4,$3,$4,$5,CASE WHEN $4='pending' THEN NULL ELSE now() END,
          CASE WHEN $4='pending' THEN NULL ELSE $6::uuid END)`,
          [
            profileId,
            id,
            body,
            state,
            new Date(Date.UTC(2026, 9, day)),
            moderator.id,
          ],
        );
      }
      await addReview(featuredId, 'Earlier review text', 'approved', 1);
      await addReview(
        featuredId,
        'Новый\tотзыв\n' + '🙂'.repeat(170),
        'approved',
        2,
      );
      await addReview(featuredId, ' \t\n\u00a0 ', 'approved', 3);
      await addReview(featuredId, 'Pending review text', 'pending', 4);
      await addReview(featuredId, 'Rejected review text', 'rejected', 5);
      await addReview(selected.id, 'Отзыв\u00a0об агентстве', 'approved', 1);

      const allAgents = await find({ kind: 'agent', q: 'Release' });
      const card = allAgents.items.find(({ id }) => id === featuredId)!;
      assert.equal(card.reviewExcerpt, 'Новый отзыв ' + '🙂'.repeat(147) + '…');
      assert.deepEqual(card.agencies, [alpha, beta]);
      assert.equal(card.agencyCount, 3);
      const empty = allAgents.items.find(({ id }) => id === unlinkedId)!;
      assert.equal(empty.reviewExcerpt, null);
      assert.deepEqual(empty.agencies, []);
      assert.equal(empty.agencyCount, 0);
      assert.ok(
        !JSON.stringify(allAgents).includes('Private author identifier'),
      );

      const filtered = await find({
        kind: 'agent',
        agency: selected.id,
        q: 'Release',
      });
      assert.deepEqual(
        filtered.items.map(({ id }) => id),
        [featuredId],
      );
      assert.deepEqual(filtered.items[0]!.agencies, [selected, alpha]);
      assert.equal(filtered.items[0]!.agencyCount, 3);
      assert.deepEqual(filtered.agencyFilter, selected);
      assert.equal(filtered.counts.agency, allAgents.counts.agency);
      for (const id of [hidden.id, disabled.id, randomUUID()]) {
        const unavailable = await find({
          kind: 'agent',
          agency: id,
          q: 'Release',
        });
        assert.deepEqual(unavailable.items, []);
        assert.equal(unavailable.agencyFilter, null);
      }
      const inactiveMember = await find({
        kind: 'agent',
        agency: former.id,
        q: 'Release',
      });
      assert.deepEqual(inactiveMember.items, []);
      assert.deepEqual(inactiveMember.agencyFilter, former);

      const detail = await fetch(base + 'professionals/' + featuredId);
      assert.equal(detail.status, 200);
      assert.deepEqual(
        ((await detail.json()) as { agencies: object[] }).agencies,
        [alpha, beta, selected],
      );
      const agencies = await find({
        kind: 'agency',
        regionCode: 'moscow_oblast',
        q: 'Release Charlie',
        agency: 'ignored',
      });
      assert.equal(agencies.items[0]!.reviewExcerpt, 'Отзыв об агентстве');
      assert.equal(Object.hasOwn(agencies, 'agencyFilter'), false);
      assert.equal(Object.hasOwn(agencies.items[0]!, 'agencies'), false);
      const compact = await find({ q: 'Release Featured', agency: 'ignored' });
      assert.deepEqual(Object.keys(compact.items[0]!).sort(), [
        'id',
        'kind',
        'name',
      ]);

      async function options(query: Record<string, string>) {
        const response = await fetch(
          base + 'professional-agency-options?' + new URLSearchParams(query),
        );
        assert.equal(response.status, 200);
        return response.json() as Promise<{
          items: { id: string; name: string }[];
          hasMore: boolean;
        }>;
      }
      assert.deepEqual(await options({ q: 'release' }), {
        items: [alpha, beta, selected, former],
        hasMore: false,
      });
      assert.deepEqual(await options({ q: '%' }), {
        items: [],
        hasMore: false,
      });
      for (let i = 0; i < 13; i++)
        await addAgency('Paging ' + String(i).padStart(2, '0'));
      const firstOptions = await options({ q: 'paging' });
      assert.equal(firstOptions.hasMore, true);
      assert.equal(firstOptions.items.length, 12);
      assert.deepEqual(await options({ q: 'paging', page: '2' }), {
        items: [
          {
            id: (await options({ q: 'paging 12' })).items[0]!.id,
            name: 'Paging 12',
          },
        ],
        hasMore: false,
      });
    },
  );
});
