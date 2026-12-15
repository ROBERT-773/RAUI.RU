import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, passwordMatches, token } from './common/security';
import {
  VerificationDelivery,
  type VerificationMessage,
} from './modules/auth/delivery';
import {
  freshStaffBearer,
  staffBearerHash,
} from './test-helpers/staff-session';
import { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';

interface DirectoryItem {
  id: string;
  canResetPassword?: boolean;
  matchedPhone?: string | null;
  publiclyVisible?: boolean;
}
interface Page {
  items: DirectoryItem[];
  nextCursor: string | null;
}

test('administrators search users and all listing states with scoped results and stable pages', async (t) => {
  assert.match(
    new URL(process.env.TEST_DATABASE_URL!).pathname,
    /^\/raui_test_[a-f0-9]+$/,
  );
  assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
  const migrationPool = new Pool({
    connectionString: process.env.TEST_DATABASE_URL,
  });
  try {
    await migrate(migrationPool);
  } finally {
    await migrationPool.end();
  }
  const messages: VerificationMessage[] = [];
  let deliveryUnavailable = false;
  const module = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(VerificationDelivery)
    .useValue({
      async send(message: VerificationMessage) {
        messages.push(message);
        if (deliveryUnavailable)
          throw new Error(
            'Provider failed for ' + message.destination + ' ' + message.token,
          );
      },
    })
    .compile();
  const app = module.createNestApplication({
    logger: false,
    bodyParser: false,
  });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const db = app.get(Database);
  const base = (await app.getUrl()) + '/v1/admin/search/';
  async function user(role: string, name: string, phone: string | null = null) {
    const secret = token(),
      id = randomUUID(),
      email = id + '@example.test';
    const [row] = await db.rows<{ publicId: string }>(
      `INSERT INTO users
      (id,email,password_hash,display_name,role,registration_approval_state,email_verified_at,phone_verified_at,phone)
      VALUES ($1,$2,'fixture',$3,$4,'approved',now(),now(),$5) RETURNING public_id::text AS "publicId"`,
      [id, email, name, role, phone],
    );
    await acceptFixtureDocuments(db.pool, id);
    await db.pool.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [
        id,
        role === 'admin' ? staffBearerHash(secret) : hash(secret),
        hash(token()),
      ],
    );
    return { id, email, secret, publicId: row!.publicId };
  }
  const target = await user('agent', 'Раиса 100%_Дом', '+79000000031');
  const admin = await user('admin', 'Admin'),
    staff = await user('buyer', 'Moderator'),
    buyer = await user('buyer', 'Buyer');
  await db.pool.query(
    "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.read',$2)",
    [staff.id, admin.id],
  );
  staff.secret = await freshStaffBearer(db.pool, staff.id);
  await db.pool.query(
    "INSERT INTO seller_contact_phones(user_id,phone,slot) VALUES($1,'+79000000032',1)",
    [target.id],
  );
  const request = (kind: string, body: unknown, secret?: string) =>
    fetch(base + kind, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
      },
      body: JSON.stringify(body),
    });
  const search = async (
    kind: string,
    query: string,
    after?: string,
  ): Promise<Page> => {
    const r = await request(
      kind,
      { query, ...(after ? { after } : {}) },
      admin.secret,
    );
    assert.equal(r.status, 200);
    return (await r.json()) as Page;
  };
  for (const kind of ['users', 'listings']) {
    assert.equal((await request(kind, { query: 'test' })).status, 401);
    assert.equal(
      (await request(kind, { query: 'test' }, buyer.secret)).status,
      403,
    );
    assert.equal(
      (await request(kind, { query: 'test' }, staff.secret)).status,
      403,
    );
    for (const bad of [
      { query: '  ' },
      { query: '%_' },
      { query: 'a\0b' },
      { query: 'x'.repeat(321) },
      { query: '1', after: 'bad' },
      { query: 'q', ownerId: target.id },
    ])
      assert.equal((await request(kind, bad, admin.secret)).status, 400);
  }
  const userRow = {
    id: target.id,
    publicId: target.publicId,
    email: target.email,
    name: 'Раиса 100%_Дом',
    active: true,
    role: 'agent',
    canResetPassword: true,
    matchedPhone: null,
  };
  for (const query of [
    target.publicId,
    target.email.toUpperCase(),
    ' аИСа ',
    '100%_доМ',
  ])
    assert.deepEqual(await search('users', query), {
      items: [userRow],
      nextCursor: null,
    });
  for (const [query, matchedPhone] of [
    ['8 (900) 000-00-31', '+79000000031'],
    ['+7 900 000-00-31', '+79000000031'],
    ['8 (900) 000-00-32', '+79000000032'],
  ]) {
    assert.deepEqual(await search('users', query!), {
      items: [{ ...userRow, matchedPhone }],
      nextCursor: null,
    });
  }
  // Legacy users.phone rows may predate the E.164 contact-phone backfill.
  const legacy = await user('owner', 'Старый профиль', '8 (900) 000-00-41');
  for (const query of ['8 (900) 000-00-41', '+79000000041']) {
    assert.deepEqual(
      (await search('users', query)).items.map(({ id, matchedPhone }) => [
        id,
        matchedPhone,
      ]),
      [[legacy.id, '+79000000041']],
    );
  }
  for (const query of ['+7 (900) 000-00-4', '8 (900) 000-00-42']) {
    assert.deepEqual((await search('users', query)).items, []);
  }
  assert.deepEqual(
    (await search('users', legacy.email)).items.map(({ id, matchedPhone }) => [
      id,
      matchedPhone,
    ]),
    [[legacy.id, null]],
  );
  assert.deepEqual(
    (await search('users', '8 (900) 000-00-31')).items.map(({ id }) => id),
    [target.id],
  );
  for (const miss of [
    '900000003',
    '+7 (900) 000',
    'example.test',
    target.email.slice(1),
    '100x_доМ',
    '9'.repeat(300),
  ])
    assert.deepEqual(await search('users', miss), {
      items: [],
      nextCursor: null,
    });
  // Registration lookup also works before verification (there is no slot-zero row).
  await db.pool.query(
    'UPDATE users SET phone=$2,phone_verified_at=NULL WHERE id=$1',
    [buyer.id, '+79000000033'],
  );
  assert.deepEqual(
    (await search('users', '8(900)0000033')).items.map((x) => [
      x.id,
      x.matchedPhone,
    ]),
    [[buyer.id, '+79000000033']],
  );
  const { rows: ids } = await db.pool.query<{
    id: string;
  }>(`INSERT INTO users(email,password_hash,display_name,role)
    SELECT gen_random_uuid()::text||'@test.invalid','fixture','Directory user '||i,'owner' FROM generate_series(1,26)i RETURNING id`);
  const firstUsers = await search('users', 'directory USER');
  assert.equal(firstUsers.items.length, 25);
  assert.equal(firstUsers.nextCursor, firstUsers.items.at(-1)!.id);
  await db.pool.query('DELETE FROM users WHERE id=$1', [firstUsers.nextCursor]);
  const nextUsers = await search(
    'users',
    'directory USER',
    firstUsers.nextCursor!,
  );
  assert.deepEqual(
    [...firstUsers.items, ...nextUsers.items].map((x) => x.id),
    ids.map((x) => x.id).sort(),
  );
  assert.equal(nextUsers.nextCursor, null);
  const [property] = await db.rows<{ id: string }>(
    `WITH a AS (INSERT INTO addresses(formatted,locality,point) VALUES('Москва, улица 70%_Парк','Москва',ST_SetSRID(ST_MakePoint(37,55),4326)) RETURNING id)
    INSERT INTO properties(created_by,category_code,address_id) SELECT $1,'apartment',id FROM a RETURNING id`,
    [target.id],
  );
  const [source] = await db.rows<{ id: string }>(
    "INSERT INTO listing_sources(kind) VALUES ('direct') RETURNING id",
  );
  async function listing(status: string, seller: string, title: string) {
    const [l] = await db.rows<{ id: string }>(
      `INSERT INTO listings(property_id,source_id,seller_id,deal_type,price,title,status)
       VALUES($1,$2,$3,'long_rent',100,$4,$5) RETURNING id`,
      [property!.id, source!.id, seller, title, status],
    );
    return l!.id;
  }
  const published = await listing('published', target.id, 'Светлая квартира');
  for (const s of ['draft', 'moderation', 'archived', 'paused']) {
    const id = await listing(s, target.id, 'Другая квартира');
    assert.deepEqual(
      (await search('listings', id)).items.map((x) => [
        x.id,
        x.publiclyVisible,
      ]),
      [[id, false]],
    );
  }
  const hidden = await listing('published', buyer.id, 'Тоже квартира');
  const otherAgent = await user('agent', 'Другой агент');
  for (const [secret, status, owner] of [
    [target.secret, 204, 'true'],
    [admin.secret, 204, 'false'],
    [otherAgent.secret, 403, null],
    [buyer.secret, 403, null],
    [undefined, 401, null],
  ] as const) {
    const access = await fetch(
      (await app.getUrl()) + '/v1/listings/' + published + '/manage',
      {
        headers: secret ? { Authorization: 'Bearer ' + secret } : {},
      },
    );
    assert.equal(access.status, status);
    assert.equal(access.headers.get('X-Raui-Listing-Owner'), owner);
  }
  const sellerMatches = await request(
    'listings',
    { query: target.publicId, by: 'seller' },
    admin.secret,
  );
  assert.equal(sellerMatches.status, 200);
  const { items: sellerListings } = (await sellerMatches.json()) as {
    items: { id: string; status: string; sellerPublicId: string }[];
  };
  assert.deepEqual(sellerListings.map((row) => row.status).sort(), [
    'archived',
    'draft',
    'moderation',
    'paused',
    'published',
  ]);
  assert.ok(
    sellerListings.every(
      (row) => row.sellerPublicId === target.publicId && row.id !== hidden,
    ),
  );
  assert.deepEqual(
    (await search('listings', hidden)).items.map((x) => x.publiclyVisible),
    [false],
  );
  const expectedListing = {
    id: published,
    price: '100.00',
    area: null,
    floor: null,
    sellerPublicId: target.publicId,
    title: 'Светлая квартира',
    address: 'Москва, улица 70%_Парк',
    status: 'published',
    dealType: 'long_rent',
    publiclyVisible: true,
  };
  const cabinet = await fetch((await app.getUrl()) + '/v1/listings?limit=20', {
    headers: { Authorization: 'Bearer ' + target.secret },
  });
  assert.equal(cabinet.status, 200);
  const ownRows = (await cabinet.json()) as {
    id: string;
    address: string;
    floor: string | null;
  }[];
  assert.equal(
    ownRows.find((row) => row.id === published)?.address,
    expectedListing.address,
  );
  assert.equal(ownRows.find((row) => row.id === published)?.floor, null);
  assert.ok(!ownRows.some((row) => row.id === hidden));
  const filtered = await fetch(
    (await app.getUrl()) + '/v1/listings?status=archived&deal=rent&q=70%25_',
    {
      headers: { Authorization: 'Bearer ' + target.secret },
    },
  );
  assert.equal(filtered.status, 200);
  assert.deepEqual(
    ((await filtered.json()) as { status: string }[]).map((row) => row.status),
    ['archived'],
  );
  for (const query of [published.toUpperCase(), 'ВЕТлая'])
    assert.deepEqual(await search('listings', query), {
      items: [expectedListing],
      nextCursor: null,
    });
  assert.equal((await search('listings', '70%_парК')).items.length, 6);
  assert.deepEqual((await search('listings', '70x_Парк')).items, []);
  const { rows: listingIds } = await db.pool.query<{ id: string }>(
    `INSERT INTO listings(property_id,source_id,seller_id,deal_type,title,status)
    SELECT $1,$2,$3,'sale','Directory listing '||i,'draft' FROM generate_series(1,26)i RETURNING id`,
    [property!.id, source!.id, target.id],
  );
  const firstListings = await search('listings', 'Directory listing');
  assert.equal(firstListings.items.length, 25);
  assert.equal(firstListings.nextCursor, firstListings.items.at(-1)!.id);
  const nextListings = await search(
    'listings',
    'Directory listing',
    firstListings.nextCursor!,
  );
  assert.equal(nextListings.nextCursor, null);
  assert.deepEqual(
    [...firstListings.items, ...nextListings.items].map((x) => x.id),
    listingIds.map((x) => x.id).sort(),
  );
  const api = (await app.getUrl()) + '/v1/';
  const bearer = ({ secret }: { secret: string }) => ({
    Authorization: 'Bearer ' + secret,
  });
  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(api + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const reset = (
    id: string,
    body: unknown,
    headers: Record<string, string> = bearer(admin),
  ) => post('admin/users/' + id + '/password-reset', body, headers);
  const expected = (recipient: { email: string }, actor = admin) => ({
    expectedActorId: actor.id,
    expectedEmail: recipient.email,
  });
  const confirm = (message: VerificationMessage, password = token()) =>
    post('auth/password-reset/confirm', { token: message.token, password });
  const resetAudit = (id: string) =>
    db.rows<{ actor_id: string; action: string; data: unknown }>(
      `SELECT actor_id,action,data FROM audit_events
       WHERE entity_type='user' AND entity_id=$1 AND action LIKE 'admin.password_reset.%' ORDER BY id`,
      [id],
    );
  async function checkPrivate(
    response: Response,
    message: VerificationMessage,
  ) {
    const payload =
      JSON.stringify([...response.headers]) + (await response.clone().text());
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.ok(
      !payload.includes(message.token) &&
        !payload.includes(message.destination),
    );
  }
  async function checkCooldown(response: Response, hourly = false) {
    assert.equal(response.status, 429);
    const seconds = Number(response.headers.get('retry-after'));
    assert.ok(
      Number.isInteger(seconds) &&
        seconds > 0 &&
        seconds <= (hourly ? 3600 : 60),
    );
    if (hourly) assert.ok(seconds > 60);
    assert.deepEqual(await response.json(), {
      code: 'admin_password_reset_rate_limited',
      retryAfterSeconds: seconds,
    });
  }

  const otherAdmin = await user('admin', 'Second admin');
  const cookie = token(),
    ordinary = token(),
    csrf = token();
  await db.pool.query(
    `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
     VALUES($1,$2,$3,now()+interval '1 hour'), ($1,$4,$3,now()+interval '1 hour')`,
    [admin.id, 'staff:v1:' + hash(cookie), hash(csrf), hash(ordinary)],
  );
  const browser = {
    Cookie: 'raui_session=' + cookie,
    Origin: process.env.WEB_ORIGIN!,
  };
  const authorized = { ...browser, 'X-CSRF-Token': csrf };

  await t.test(
    'only a staff administrator may request a reset and cookie requests require CSRF',
    async () => {
      assert.equal((await reset(target.id, expected(target), {})).status, 401);
      assert.equal(
        (
          await reset(target.id, expected(target), {
            ...authorized,
            Cookie: 'raui_session=' + ordinary,
          })
        ).status,
        403,
      );
      for (const actor of [buyer, staff])
        assert.equal(
          (await reset(target.id, expected(target, actor), bearer(actor)))
            .status,
          403,
        );
      assert.equal(
        (await reset(target.id, expected(target), browser)).status,
        403,
      );
      assert.equal(
        (
          await reset(target.id, expected(target), {
            ...authorized,
            Origin: 'https://other.example.test',
          })
        ).status,
        403,
      );
      assert.equal(messages.length, 0);
    },
  );

  await t.test(
    'the selected user, current admin and verified email must still match',
    async () => {
      for (const body of [
        {},
        { expectedActorId: admin.id },
        { expectedEmail: target.email },
        { ...expected(target), destination: buyer.email },
        { ...expected(target), password: token() },
      ])
        assert.equal((await reset(target.id, body)).status, 400);
      assert.equal((await reset(randomUUID(), expected(target))).status, 404);
      assert.equal(
        (await reset(target.id, expected(target), bearer(otherAdmin))).status,
        409,
      );
      assert.equal((await reset(buyer.id, expected(target))).status, 409);
      const changed = await user('agency', 'Changed address');
      await db.pool.query('UPDATE users SET email=$2 WHERE id=$1', [
        changed.id,
        randomUUID() + '@example.test',
      ]);
      assert.equal((await reset(changed.id, expected(changed))).status, 409);
      for (const disabled of [true, false]) {
        const unavailable = await user('owner', 'Unavailable');
        await db.pool.query(
          disabled
            ? 'UPDATE users SET active=false WHERE id=$1'
            : 'UPDATE users SET email_verified_at=NULL WHERE id=$1',
          [unavailable.id],
        );
        assert.equal(
          (await search('users', unavailable.email)).items[0]?.canResetPassword,
          false,
        );
        assert.equal(
          (await reset(unavailable.id, expected(unavailable))).status,
          409,
        );
      }
      assert.equal(messages.length, 0);
      assert.deepEqual(await resetAudit(target.id), []);
    },
  );

  await t.test(
    'a confirmed email receives one private reset and only redemption changes that account',
    async () => {
      const result = await reset(target.id, expected(target), authorized);
      assert.equal(result.status, 200);
      assert.equal(messages.length, 1);
      const sent = messages[0]!;
      assert.equal(sent.purpose, 'reset');
      assert.ok(
        sent.destination === target.email &&
          /^[A-Za-z0-9_-]{43}$/.test(sent.token),
      );
      await checkPrivate(result, sent);
      assert.deepEqual(await result.json(), { accepted: true });
      const audit = await resetAudit(target.id);
      assert.deepEqual(
        audit.map((x) => [x.actor_id, x.action]),
        [[admin.id, 'admin.password_reset.requested']],
      );
      assert.ok(
        !JSON.stringify(audit).includes(sent.token) &&
          !JSON.stringify(audit).includes(target.email),
      );
      const challenge = await db.pool.query(
        `SELECT 1 FROM auth_challenges WHERE user_id=$1 AND purpose='reset'
       AND token_hash=$2 AND used_at IS NULL AND destination=$3
       AND expires_at BETWEEN now()+interval '14 minutes' AND now()+interval '15 minutes 1 second'`,
        [target.id, hash(sent.token), target.email],
      );
      assert.equal(challenge.rowCount, 1);
      const active = async (id: string) =>
        (
          await db.pool.query(
            'SELECT 1 FROM sessions WHERE user_id=$1 AND revoked_at IS NULL',
            [id],
          )
        ).rowCount;
      const saved = async (id: string) =>
        (
          await db.rows<{ password_hash: string }>(
            'SELECT password_hash FROM users WHERE id=$1',
            [id],
          )
        )[0]!.password_hash;
      assert.ok((await saved(target.id)) === 'fixture');
      assert.equal(await active(target.id), 1);
      await checkCooldown(
        await reset(
          target.id,
          expected(target, otherAdmin),
          bearer(otherAdmin),
        ),
      );
      assert.equal(messages.length, 1);
      const password = token();
      assert.equal((await confirm(sent, password)).status, 201);
      assert.equal((await confirm(sent)).status, 400);
      assert.ok(await passwordMatches(password, await saved(target.id)));
      assert.equal(await active(target.id), 0);
      assert.ok((await saved(buyer.id)) === 'fixture');
      assert.equal(await active(buyer.id), 1);
    },
  );

  await t.test(
    'simultaneous resets from two administrators send just one email and audit the winner',
    async () => {
      const person = await user('agency', 'Parallel');
      const actors = [admin, otherAdmin];
      const results = await Promise.all(
        actors.map((actor) =>
          reset(person.id, expected(person, actor), bearer(actor)),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 429]);
      await checkCooldown(results.find((r) => r.status === 429)!);
      const sent = messages.filter((m) => m.destination === person.email);
      assert.equal(sent.length, 1);
      const winner = actors[results.findIndex((r) => r.status === 200)]!;
      const audit = await resetAudit(person.id);
      assert.deepEqual(
        audit.map((x) => [x.actor_id, x.action]),
        [[winner.id, 'admin.password_reset.requested']],
      );
      assert.equal((await confirm(sent[0]!)).status, 201);
    },
  );

  await t.test(
    'an email provider failure is audited, redacted, rate limited and leaves no usable link',
    async () => {
      const person = await user('owner', 'Delivery failure');
      deliveryUnavailable = true;
      let result: Response;
      try {
        result = await reset(person.id, expected(person));
      } finally {
        deliveryUnavailable = false;
      }
      assert.equal(result.status, 503);
      const sent = messages.find((m) => m.destination === person.email)!;
      assert.ok(sent);
      await checkPrivate(result, sent);
      const audit = await resetAudit(person.id);
      assert.ok(
        audit.some(
          (row) =>
            row.actor_id === admin.id &&
            row.action === 'admin.password_reset.delivery_failed',
        ),
      );
      assert.ok(
        !JSON.stringify(audit).includes(sent.token) &&
          !JSON.stringify(audit).includes(person.email),
      );
      assert.equal((await confirm(sent)).status, 400);
      await checkCooldown(await reset(person.id, expected(person)));
      assert.equal(
        messages.filter((m) => m.destination === person.email).length,
        1,
      );
    },
  );

  await t.test(
    'a later email change invalidates an already delivered reset link',
    async () => {
      const person = await user('buyer', 'Email changed after delivery');
      assert.equal((await reset(person.id, expected(person))).status, 200);
      const sent = messages.find((m) => m.destination === person.email)!;
      await db.pool.query('UPDATE users SET email=$2 WHERE id=$1', [
        person.id,
        randomUUID() + '@example.test',
      ]);
      assert.equal((await confirm(sent)).status, 400);
    },
  );

  await t.test(
    'a staff reset uses the same password rules and signs the administrator out only on confirmation',
    async () => {
      const current = () =>
        request('users', { query: target.email }, otherAdmin.secret);
      const response = await reset(
        otherAdmin.id,
        expected(otherAdmin, otherAdmin),
        bearer(otherAdmin),
      );
      assert.equal(response.status, 200);
      const sent = messages.find((m) => m.destination === otherAdmin.email)!;
      assert.ok(sent);
      await checkPrivate(response, sent);
      assert.equal((await confirm(sent, token().slice(0, 8))).status, 422);
      assert.equal((await current()).status, 200);
      const password = token().slice(0, 12);
      assert.equal((await confirm(sent, password)).status, 201);
      assert.equal((await current()).status, 401);
      const login = await post('auth/staff-sign-in/password', {
        email: otherAdmin.email,
        password,
      });
      assert.equal(login.status, 201);
      assert.ok(
        ((await login.json()) as { user: { id: string } }).user.id ===
          otherAdmin.id,
      );
    },
  );

  await t.test('five reset links in an hour count even after use', async () => {
    const person = await user('owner', 'Hourly limit');
    await db.pool.query(
      `INSERT INTO auth_challenges(user_id,purpose,token_hash,destination,created_at,expires_at,used_at)
       SELECT $1,'reset',gen_random_uuid()::text,$2,now()-interval '10 minutes',now()+interval '5 minutes',now() FROM generate_series(1,5)`,
      [person.id, person.email],
    );
    const result = await reset(person.id, expected(person));
    await checkCooldown(result, true);
    assert.ok(!messages.some((m) => m.destination === person.email));
  });

  // The standard admin guard must also enforce session assurance when enabled.
  const previousKey = process.env.STAFF_TOTP_ENCRYPTION_KEY,
    previousFlag = process.env.STAFF_TOTP_REQUIRED;
  try {
    process.env.STAFF_TOTP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    process.env.STAFF_TOTP_REQUIRED = 'true';
    assert.equal((await reset(buyer.id, expected(buyer))).status, 403);
    for (const kind of ['users', 'listings'])
      assert.equal(
        (await request(kind, { query: 'test' }, admin.secret)).status,
        403,
      );
  } finally {
    if (previousKey === undefined) delete process.env.STAFF_TOTP_ENCRYPTION_KEY;
    else process.env.STAFF_TOTP_ENCRYPTION_KEY = previousKey;
    if (previousFlag === undefined) delete process.env.STAFF_TOTP_REQUIRED;
    else process.env.STAFF_TOTP_REQUIRED = previousFlag;
  }
});
