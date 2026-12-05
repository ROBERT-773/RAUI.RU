import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';
import { hash, passwordHash, token } from './common/security';
import { ObjectStorage } from './modules/media/storage';

test('delegated moderation permissions require explicit admin grants and respect immediate revocation', async (t) => {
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
  async function account(role: 'admin' | 'owner') {
    const id = randomUUID(),
      secret = token();
    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at) VALUES($1,$2,'fixture','Fixture',$3,now(),now())",
      [id, `${id}@example.test`, role],
    );
    await acceptFixtureDocuments(pool, id);
    await pool.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
      [id, hash(secret), hash(token())],
    );
    return { id, secret };
  }
  async function call(
    path: string,
    actor: { secret: string },
    method = 'GET',
    body?: unknown,
    key: string = randomUUID(),
  ) {
    return fetch(`${base}/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${actor.secret}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  const mediaKey = `staff-fixture/${randomUUID()}.jpg`;
  try {
    const admin = await account('admin'),
      staff = await account('owner'),
      other = await account('owner');
    const permissions = `/admin/users/${staff.id}/permissions`;
    const grant = (permission: string, granted: boolean) =>
      call(permissions, admin, 'PATCH', {
        permission,
        granted,
        reason: 'Assigned moderation duty',
      });
    async function readPermissions(actor: { secret: string }) {
      const response = await call('/auth/me', actor);
      assert.equal(response.status, 200);
      return ((await response.json()) as { staffReadPermissions: string[] })
        .staffReadPermissions;
    }
    assert.deepEqual(await readPermissions(staff), []);
    assert.equal((await call('/admin/moderation', staff)).status, 403);
    assert.equal((await grant('moderation.read', true)).status, 200);
    assert.deepEqual(await readPermissions(staff), ['moderation.read']);
    assert.deepEqual(await readPermissions(other), []);
    const password = 'test-only-fixture-password';
    await pool.query('UPDATE users SET password_hash=$2 WHERE id=$1', [
      staff.id,
      await passwordHash(password),
    ]);
    const login = await fetch(base + '/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: staff.id + '@example.test', password }),
    });
    assert.equal(login.status, 201);
    const session = (await login.json()) as {
      user: { staffReadPermissions: string[] };
    };
    assert.deepEqual(session.user.staffReadPermissions, ['moderation.read']);
    await pool.query(
      "UPDATE users SET registration_approval_state='pending' WHERE id=$1",
      [staff.id],
    );
    assert.deepEqual(await readPermissions(staff), []);
    await pool.query(
      "UPDATE users SET registration_approval_state='approved' WHERE id=$1",
      [staff.id],
    );
    assert.equal((await call('/admin/moderation', staff)).status, 200);
    assert.equal((await call('/admin/users', staff)).status, 403);
    assert.equal((await call(permissions, staff)).status, 403);
    assert.equal(
      (
        await call(permissions, staff, 'PATCH', {
          permission: 'moderation.decide',
          granted: true,
          reason: 'Self grant attempt',
        })
      ).status,
      403,
    );
    assert.equal((await grant('admin', true)).status, 400);
    assert.equal(
      (
        await call(permissions, admin, 'PATCH', {
          permission: 'moderation.read',
          granted: true,
          reason: ' ',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(`/admin/users/${admin.id}/permissions`, admin, 'PATCH', {
          permission: 'moderation.read',
          granted: true,
          reason: 'Own privileges',
        })
      ).status,
      403,
    );
    const listed = await call(permissions, admin);
    assert.equal(listed.status, 200);
    assert.deepEqual(await listed.json(), {
      userId: staff.id,
      permissions: ['moderation.read'],
    });
    async function pending(seller: string) {
      const address = randomUUID(),
        property = randomUUID(),
        source = randomUUID(),
        listing = randomUUID(),
        id = randomUUID();
      await pool.query(
        "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'Fixture','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
        [address],
      );
      await pool.query(
        "INSERT INTO properties(id,created_by,category_code,address_id) VALUES($1,$2,'apartment',$3)",
        [property, seller, address],
      );
      await pool.query(
        "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
        [source],
      );
      await pool.query(
        "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,title,status) VALUES($1,$2,$3,$4,'sale','Fixture listing','moderation')",
        [listing, property, source, seller],
      );
      await pool.query(
        'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,1)',
        [id, listing],
      );
      return id;
    }
    const otherCase = await pending(other.id),
      ownCase = await pending(staff.id);
    const matchingCases = await call('/admin/moderation?q=' + otherCase, staff);
    assert.equal(matchingCases.status, 200);
    const found = (await matchingCases.json()) as {
      id: string;
      address: string;
      title: string;
    }[];
    assert.equal(found.length, 1);
    assert.equal(found[0]?.id, otherCase);
    assert.equal(found[0]?.address, 'Fixture');
    assert.equal(found[0]?.title, 'Fixture listing');
    const author = (
      await pool.query<{ publicId: string; displayName: string; role: string }>(
        'SELECT public_id::text AS "publicId",display_name AS "displayName",role FROM users WHERE id=$1',
        [other.id],
      )
    ).rows[0]!;
    const authorCases = await call(
      '/admin/moderation?q=author%3A' + author.publicId,
      staff,
    );
    assert.equal(authorCases.status, 200);
    assert.deepEqual(
      ((await authorCases.json()) as { id: string }[]).map(({ id }) => id),
      [otherCase],
    );
    const firstPage = (await (
      await call('/admin/moderation?limit=1&q=fixture', staff)
    ).json()) as { id: string }[];
    assert.equal(firstPage.length, 1);
    const nextPage = (await (
      await call(
        '/admin/moderation?limit=1&q=fixture&after=' + firstPage[0]!.id,
        staff,
      )
    ).json()) as { id: string }[];
    assert.equal(nextPage.length, 1);
    assert.notEqual(nextPage[0]!.id, firstPage[0]!.id);
    assert.equal(
      (await call('/admin/moderation?after=invalid', staff)).status,
      400,
    );
    assert.deepEqual(
      await (await call('/admin/moderation?q=%25', staff)).json(),
      [],
    );
    const decide = (id: string) =>
      call(`/admin/moderation/${id}/decision`, staff, 'POST', {
        decision: 'reject',
        reason: 'Listing information requires correction',
      });
    const materials = await call(
      `/admin/moderation/${otherCase}/materials`,
      staff,
    );
    assert.equal(materials.status, 200);
    const materialData = (await materials.json()) as {
      complaints: string[] | null;
      author: {
        publicId: string;
        displayName: string;
        role: string;
        organizationName: string | null;
      };
      listing: { id: string; externalMedia: Record<string, string> };
    };
    assert.deepEqual(Object.keys(materialData).sort(), [
      'author',
      'caseId',
      'complaints',
      'listing',
      'listingVersion',
      'media',
      'property',
    ]);
    assert.deepEqual(materialData.author, {
      ...author,
      organizationName: null,
      totalListings: 1,
      rejectedByStaff: 0,
      confirmedViolations: 0,
    });
    assert.deepEqual(Object.keys(materialData.listing).sort(), [
      'deal_type',
      'description',
      'externalMedia',
      'id',
      'price',
      'title',
      'version',
    ]);
    assert.equal(materialData.complaints, null);
    assert.deepEqual(materialData.listing.externalMedia, {});
    assert.equal(
      (await call(`/listings/${materialData.listing.id}`, staff)).status,
      403,
    );
    const mediaId = randomUUID();
    await app
      .get(ObjectStorage)
      .put(mediaKey, Buffer.from('fixture image'), 'image/jpeg');
    await pool.query(
      "INSERT INTO media(id,listing_id,uploaded_by,kind,original_key,mime,state,variants) VALUES($1,$2,$3,'photo',$4,'image/jpeg','ready',$5)",
      [
        mediaId,
        materialData.listing.id,
        other.id,
        mediaKey,
        JSON.stringify({ small: { key: mediaKey, mime: 'image/jpeg' } }),
      ],
    );
    const image = await call(
      `/admin/moderation/${otherCase}/media/${mediaId}/small`,
      staff,
    );
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('cache-control'), 'private, no-store');
    assert.equal(await image.text(), 'fixture image');
    assert.equal(
      (await call(`/admin/moderation/${ownCase}/media/${mediaId}/small`, staff))
        .status,
      404,
    );

    await pool.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
      staff.id,
    ]);
    assert.deepEqual(await readPermissions(staff), []);
    assert.equal((await call('/admin/moderation', staff)).status, 403);
    await pool.query(
      'UPDATE users SET phone_verified_at=now(),active=false WHERE id=$1',
      [staff.id],
    );
    assert.equal((await call('/admin/moderation', staff)).status, 401);
    await pool.query('UPDATE users SET active=true WHERE id=$1', [staff.id]);
    assert.equal(
      (await call(`/admin/moderation/${randomUUID()}/materials`, staff)).status,
      404,
    );
    assert.equal((await decide(otherCase)).status, 403);
    assert.equal((await grant('moderation.decide', true)).status, 200);
    assert.equal((await decide(ownCase)).status, 403);
    assert.equal((await decide(otherCase)).status, 201);
    const confirmedCase = await pending(other.id);
    const decideViolation = (decision: string, key: string) =>
      call(
        `/admin/moderation/${confirmedCase}/decision`,
        staff,
        'POST',
        {
          decision,
          reason: 'Publication rule violation confirmed',
          confirmedViolation: true,
        },
        key,
      );
    assert.equal((await decideViolation('approve', randomUUID())).status, 400);
    const confirmationKey = randomUUID();
    assert.equal(
      (await decideViolation('reject', confirmationKey)).status,
      201,
    );
    assert.equal(
      (await decideViolation('reject', confirmationKey)).status,
      201,
    );
    const nextCase = await pending(other.id);
    const nextMaterials = await call(
      `/admin/moderation/${nextCase}/materials`,
      staff,
    );
    assert.equal(nextMaterials.status, 200);
    assert.deepEqual(
      ((await nextMaterials.json()) as { author: unknown }).author,
      {
        ...author,
        organizationName: null,
        totalListings: 3,
        rejectedByStaff: 2,
        confirmedViolations: 1,
      },
    );
    assert.equal(
      (await call(`/admin/moderation/${otherCase}/materials`, staff)).status,
      404,
    );
    assert.equal((await grant('moderation.read', false)).status, 200);
    assert.deepEqual(await readPermissions(staff), []);
    assert.equal(
      (
        await call(
          `/admin/moderation/${otherCase}/media/${mediaId}/small`,
          staff,
        )
      ).status,
      403,
    );
    assert.equal((await call('/admin/moderation', staff)).status, 403);
    assert.equal((await grant('moderation.decide', false)).status, 200);
    assert.equal((await decide(await pending(other.id))).status, 403);
    assert.equal((await call('/admin/moderation', admin)).status, 200);
    const row = (
      await pool.query('SELECT role FROM users WHERE id=$1', [staff.id])
    ).rows[0];
    assert.equal(row.role, 'owner');
    const audit = await pool.query(
      "SELECT data FROM audit_events WHERE entity_id=$1 AND action='admin.staff.permission.changed' ORDER BY id",
      [staff.id],
    );
    assert.equal(audit.rowCount, 4);
    assert.equal(audit.rows[3].data.granted, false);

    // Catch decisions/replays that retain an initial grant snapshot after waiting.
    async function decisionState(caseId: string, key: string) {
      return (
        await pool.query(
          `SELECT to_jsonb(c) AS moderation_case,to_jsonb(l) AS listing,
            (SELECT count(*)::int FROM listing_history h WHERE h.listing_id=l.id) AS history_count,
            (SELECT count(*)::int FROM audit_events a WHERE a.entity_id=l.id::text AND a.action='moderation.decided') AS audit_count,
            (SELECT count(*)::int FROM idempotency_records i WHERE i.actor_id=$2 AND i.scope=$3 AND i.key=$4) AS ledger_count,
            (SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) FROM idempotency_records i WHERE i.actor_id=$2 AND i.scope=$3 AND i.key=$4) AS ledger
            FROM moderation_cases c JOIN listings l ON l.id=c.listing_id WHERE c.id=$1`,
          [caseId, staff.id, `moderation:${caseId}`, key],
        )
      ).rows[0];
    }
    const reason = 'Listing information requires correction';
    async function reject(caseId: string, key: string) {
      return call(
        `/admin/moderation/${caseId}/decision`,
        staff,
        'POST',
        { decision: 'reject', reason },
        key,
      );
    }
    async function revokeWhileWaiting(
      caseId: string,
      key: string,
      invalidate?: () => Promise<void>,
    ) {
      const holder = await pool.connect();
      let response: Promise<Response | Error> | undefined;
      try {
        await holder.query('BEGIN');
        const pid = (await holder.query('SELECT pg_backend_pid() AS pid'))
          .rows[0].pid as number;
        await holder.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
          [`${staff.id}:moderation:${caseId}:${key}`],
        );
        response = fetch(`${base}/v1/admin/moderation/${caseId}/decision`, {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            Authorization: `Bearer ${staff.secret}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
          },
          body: JSON.stringify({ decision: 'reject', reason }),
        }).catch((error: unknown) =>
          error instanceof Error
            ? error
            : new Error('Decision transport failed'),
        );
        const deadline = performance.now() + 5000;
        let waiting = false;
        while (performance.now() < deadline) {
          waiting = (
            await pool.query(
              `SELECT EXISTS(SELECT 1 FROM pg_locks
                WHERE locktype='advisory' AND NOT granted
                AND $1=ANY(pg_blocking_pids(pid))) AS waiting`,
              [pid],
            )
          ).rows[0].waiting as boolean;
          if (waiting) break;
          await setImmediate();
        }
        assert.ok(
          waiting,
          'HTTP decision must reach the held idempotency lock',
        );
        if (invalidate) await invalidate();
        else {
          assert.equal((await grant('moderation.decide', false)).status, 200);
          assert.equal(
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM staff_permission_grants WHERE user_id=$1 AND permission='moderation.decide'",
                [staff.id],
              )
            ).rows[0].n,
            0,
            'Admin revocation must commit before the decision resumes',
          );
        }
      } finally {
        await holder.query('ROLLBACK');
        holder.release();
        // Await the HTTP operation even when synchronization assertions fail.
        if (response) await response;
      }
      assert.ok(response);
      const result = await response;
      if (result instanceof Error) throw result;
      await result.arrayBuffer();
      return result.status;
    }
    await t.test(
      'moderation grant revoked during idempotency wait prevents new decision',
      async () => {
        assert.equal((await grant('moderation.decide', true)).status, 200);
        const caseId = await pending(other.id);
        const key = randomUUID();
        const before = await decisionState(caseId, key);
        const status = await revokeWhileWaiting(caseId, key);
        assert.deepEqual(
          { status, state: await decisionState(caseId, key) },
          { status: 403, state: before },
        );
      },
    );
    await t.test(
      'moderation grant revoked during idempotency wait prevents cached replay',
      async () => {
        assert.equal((await grant('moderation.decide', true)).status, 200);
        const caseId = await pending(other.id);
        const key = randomUUID();
        assert.equal((await reject(caseId, key)).status, 201);
        const before = await decisionState(caseId, key);
        assert.equal(before.ledger_count, 1);
        const status = await revokeWhileWaiting(caseId, key);
        assert.deepEqual(
          { status, state: await decisionState(caseId, key) },
          { status: 403, state: before },
        );
      },
    );
    for (const boundary of ['revoked', 'expired'] as const) {
      await t.test(
        `moderation ${boundary} session after idempotency wait prevents mutation and replay`,
        async () => {
          assert.equal((await grant('moderation.decide', true)).status, 200);
          for (const replay of [false, true]) {
            const caseId = await pending(other.id);
            const key = randomUUID();
            if (replay) assert.equal((await reject(caseId, key)).status, 201);
            const before = await decisionState(caseId, key);
            try {
              const status = await revokeWhileWaiting(caseId, key, async () => {
                const result = await pool.query(
                  boundary === 'revoked'
                    ? 'UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND token_hash=$2 RETURNING id'
                    : 'UPDATE sessions SET expires_at=clock_timestamp() WHERE user_id=$1 AND token_hash=$2 RETURNING id',
                  [staff.id, hash(staff.secret)],
                );
                assert.equal(result.rowCount, 1);
              });
              assert.deepEqual(
                { status, state: await decisionState(caseId, key) },
                { status: 403, state: before },
              );
            } finally {
              await pool.query(
                "UPDATE sessions SET revoked_at=NULL,expires_at=clock_timestamp()+interval '1 day' WHERE user_id=$1 AND token_hash=$2",
                [staff.id, hash(staff.secret)],
              );
            }
          }
        },
      );
    }
  } finally {
    await app.get(ObjectStorage).delete(mediaKey);
    await app.close();
    await pool.end();
  }
});
