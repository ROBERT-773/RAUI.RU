import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import versions from '@raui/config/registration-documents.json' with { type: 'json' };
import listingRules from '@raui/config/registration-listing-rules.json' with { type: 'json' };
import { Pool } from 'pg';
const api = process.env.SMOKE_API_URL ?? 'http://127.0.0.1:3001';
const database = new URL(process.env.DATABASE_URL ?? '');
if (
  !['localhost', '127.0.0.1'].includes(new URL(api).hostname) ||
  !['localhost', '127.0.0.1'].includes(database.hostname) ||
  process.env.NODE_ENV === 'production' ||
  process.env.STORAGE_DRIVER === 's3' ||
  process.env.VERIFICATION_GATEWAY_URL
)
  throw new Error(
    'Core smoke requires local development API/database/adapters',
  );
const suffix = randomBytes(6).toString('hex'),
  password = randomBytes(24).toString('base64url');
const documentAcceptance = {
  termsAccepted: true,
  privacyAcknowledged: true,
  ...versions,
};
const acceptance = {
  ...documentAcceptance,
  listingRulesAccepted: true,
  listingRulesVersion: listingRules.version,
};
async function call(path, method = 'GET', body, session, key) {
  const response = await fetch(`${api}/v1${path}`, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(session ? { Authorization: `Bearer ${session.sessionToken}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, `${method} ${path} failed: ${response.status}`);
  if (response.status === 204) return;
  return response.json();
}
async function challenge(destination, purpose) {
  const text = await readFile(
    resolve(
      process.env.LOCAL_PRIVATE_DIR ?? '.cache/private',
      'verification/messages.jsonl',
    ),
    'utf8',
  );
  const messages = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  return messages
    .reverse()
    .find(
      (message) =>
        message.destination === destination && message.purpose === purpose,
    ).token;
}
async function user(prefix) {
  const email = `${prefix}-${suffix}@example.test`;
  const registered = await call('/auth/register', 'POST', {
    email,
    password,
    displayName: 'Local core smoke',
    acceptance,
    role: 'owner',
  });
  await call('/auth/verification/email/confirm', 'POST', {
    token: await challenge(email, 'email'),
  });
  const session = await call('/auth/login', 'POST', {
    email,
    password,
    transport: 'bearer',
  });
  const phone = `+7${BigInt('0x' + randomBytes(4).toString('hex'))
    .toString()
    .padStart(10, '0')}`;
  await call('/auth/verification/phone', 'POST', { phone }, session);
  await call(
    '/auth/verification/phone/confirm',
    'POST',
    { token: await challenge(phone, 'phone') },
    session,
  );
  const profile = await call('/auth/me', 'GET', undefined, session);
  assert.equal(profile.registration_approval_state, 'pending');
  assert.ok(profile.email_verified_at && profile.phone_verified_at);
  return { id: registered.id, email, session };
}
function authenticatorCode(encoded) {
  assert.ok(/^[A-Z2-7]{32}$/.test(encoded), 'Expected a Base32 fixture key');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const secret = Buffer.alloc(20);
  let value = 0;
  let bits = 0;
  let offset = 0;
  for (const character of encoded) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      secret[offset++] = (value >>> bits) & 255;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', secret).update(counter).digest();
  secret.fill(0);
  const index = digest.at(-1) & 15;
  return String((digest.readUInt32BE(index) & 0x7fffffff) % 1000000).padStart(
    6,
    '0',
  );
}
async function assureStaff(session) {
  const { required } = await call(
    '/auth/staff-totp/status',
    'GET',
    undefined,
    session,
  );
  if (!required) return;
  const { secret } = await call(
    '/auth/staff-totp/enroll',
    'POST',
    { password },
    session,
  );
  await call(
    '/auth/staff-totp/activate',
    'POST',
    { code: authenticatorCode(secret) },
    session,
  );
}
// A separate trusted fixture supplies the first reviewer in this local-only smoke.
// Registered applicants still pass through the real, audited approval API.
const { passwordHash } = await import('../dist/common/security.js');
const operatorEmail = `operator-${suffix}@example.test`;
const pool = new Pool({ connectionString: database.toString() });
try {
  await pool.query(
    "INSERT INTO users(email,password_hash,display_name,role,email_verified_at,phone_verified_at,registration_approval_state) VALUES($1,$2,'Local smoke operator','admin',now(),now(),'approved')",
    [operatorEmail, await passwordHash(password)],
  );
} finally {
  await pool.end();
}
const operator = await call('/auth/login', 'POST', {
  email: operatorEmail,
  password,
  transport: 'bearer',
});
assert.deepEqual(
  await call(
    '/auth/document-acceptance',
    'POST',
    { ...documentAcceptance, expectedUserId: operator.user.id },
    operator,
  ),
  { documentsAccepted: true },
);
await assureStaff(operator);
const owner = await user('owner'),
  moderator = await user('moderator');
for (const applicant of [owner, moderator]) {
  let cursor = null;
  let request;
  do {
    const page = await call(
      '/admin/registration-approvals' +
        (cursor ? '?after=' + encodeURIComponent(cursor) : ''),
      'GET',
      undefined,
      operator,
    );
    request = page.items.find((item) => item.user_id === applicant.id);
    cursor = page.cursor;
  } while (!request && cursor);
  assert.ok(request, 'Registered applicant must appear in approval queue');
  await call(
    `/admin/registration-approvals/${request.id}/decision`,
    'POST',
    {
      decision: 'approve',
      reason: 'Verified local built-service smoke applicant',
    },
    operator,
    randomUUID(),
  );
  assert.equal(
    (await call('/auth/me', 'GET', undefined, applicant.session))
      .registration_approval_state,
    'approved',
  );
}
// Explicit local operator bootstrap; never allowed by an unauthenticated HTTP request.
execFileSync(
  process.execPath,
  ['dist/modules/auth/bootstrap-admin.js', moderator.email],
  { stdio: 'pipe' },
);
assert.equal(
  (
    await fetch(`${api}/v1/auth/me`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${moderator.session.sessionToken}` },
    })
  ).status,
  401,
);
moderator.session = await call('/auth/login', 'POST', {
  email: moderator.email,
  password,
  transport: 'bearer',
});
await assureStaff(moderator.session);
const property = await call(
  '/properties',
  'POST',
  {
    category: 'apartment',
    address: {
      formatted: 'Москва, Тверская, smoke',
      locality: 'Москва',
      longitude: 37.6173,
      latitude: 55.7558,
    },
    attributes: { area: 50, kitchen_area: 10, rooms: 2, floor: 3, floors: 9 },
  },
  owner.session,
  randomUUID(),
);
let listing = await call(
  '/listings',
  'POST',
  {
    propertyId: property.id,
    dealType: 'sale',
    terms: { saleType: 'direct' },
    title: 'Локальная smoke-проверка',
    description: 'Тестовое объявление для проверки публикации.',
    price: 10000000,
  },
  owner.session,
  randomUUID(),
);
assert.notEqual(listing.id, property.id);
assert.equal(
  (
    await call(
      `/listings/${listing.id}/source`,
      'GET',
      undefined,
      owner.session,
    )
  ).kind,
  'direct',
);
const uploadedIds = new Set();
for (const [index, background] of [
  '#336699',
  '#644975',
  '#36654f',
  '#974e25',
  '#506979',
].entries()) {
  const image = await sharp({
    create: { width: 48, height: 32, channels: 3, background },
  })
    .png()
    .toBuffer();
  const uploaded = await call(
    '/media',
    'POST',
    {
      listingId: listing.id,
      kind: 'photo',
      filename: `smoke-${index + 1}.png`,
      mime: 'image/png',
      base64: image.toString('base64'),
    },
    owner.session,
    randomUUID(),
  );
  uploadedIds.add(uploaded.id);
}
assert.equal(uploadedIds.size, 5);
let ready = false;
for (let i = 0; i < 100; i++) {
  const assets = await call(
    `/media/listing/${listing.id}`,
    'GET',
    undefined,
    owner.session,
  );
  if (
    assets.length === uploadedIds.size &&
    assets.every(
      (asset) => uploadedIds.has(asset.id) && asset.state === 'ready',
    )
  ) {
    ready = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}
assert.ok(ready, 'Separate media worker must process the image');
listing = await call(
  `/listings/${listing.id}`,
  'GET',
  undefined,
  owner.session,
);
listing = await call(
  `/listings/${listing.id}/transitions`,
  'POST',
  { version: listing.version, status: 'processing' },
  owner.session,
  randomUUID(),
);
listing = await call(
  `/listings/${listing.id}/transitions`,
  'POST',
  { version: listing.version, status: 'moderation' },
  owner.session,
  randomUUID(),
);
const pending = (
  await call('/admin/moderation', 'GET', undefined, moderator.session)
).find((item) => item.listing_id === listing.id);
assert.ok(pending, 'Submitted listing must appear in the moderation queue');
await call(
  `/admin/moderation/${pending.id}/decision`,
  'POST',
  { decision: 'approve', reason: 'Local built-service smoke' },
  moderator.session,
  randomUUID(),
);
const published = await call(`/listings/${listing.id}/public`);
assert.equal(published.id, listing.id);
assert.deepEqual(
  new Set(published.media.map((asset) => asset.id)),
  uploadedIds,
);
assert.ok(published.media[0].variants.thumb.url);
assert.equal(
  (await fetch(`${api}/v1/media/${published.media[0].id}/thumb`)).status,
  200,
);
await call('/auth/logout-all', 'POST', {}, owner.session);
assert.equal(
  (
    await fetch(`${api}/v1/auth/me`, {
      headers: { Authorization: `Bearer ${owner.session.sessionToken}` },
    })
  ).status,
  401,
);
await call('/auth/logout-all', 'POST', {}, moderator.session);
await call('/auth/logout-all', 'POST', {}, operator);
console.log(
  'Built-service core smoke passed: real local delivery, auth, staff registration approval, operator bootstrap, domain entities, separate media worker, moderation, publication and revocation',
);
