import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';
import { ObjectStorage } from './modules/media/storage';
import { publicCertificateRows } from './modules/professional/public-certificate-visibility';
import { publicProfessionalRating } from './modules/professional/reviews';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

type PublicProfile = {
  id: string;
  certificates: string[];
  rating: number | null;
  reviewCount: number;
  writtenReviewCount: number;
};

test('legacy certificate reader and current API preserve privacy across actual profile migrations', async (t) => {
  const uri = new URL(process.env.TEST_DATABASE_URL ?? '');
  assert.ok(['127.0.0.1', 'localhost'].includes(uri.hostname));
  assert.match(uri.pathname, /^\/raui_test_[a-z\d_]+$/);
  assert.ok(
    process.env.DATABASE_URL === process.env.TEST_DATABASE_URL,
    'The fixture and API must use the same isolated database.',
  );
  const db = new Pool({ connectionString: uri.toString() });
  t.after(() => db.end());
  assert.equal(process.env.STORAGE_DRIVER, 'local');
  assert.ok(process.env.LOCAL_PRIVATE_DIR);
  await mkdir(process.env.LOCAL_PRIVATE_DIR, { recursive: true });
  const legacy = await mkdtemp(join(process.env.LOCAL_PRIVATE_DIR, 'legacy-'));
  for (const file of await readdir('migrations')) {
    if (/^\d+_.+\.sql$/.test(file) && file < '106_')
      await copyFile(join('migrations', file), join(legacy, file));
  }
  await migrate(db, legacy);

  const owner = randomUUID();
  const writer = randomUUID();
  const rater = randomUUID();
  const profile = randomUUID();
  const legacyPublic = randomUUID();
  const legacyHidden = randomUUID();
  const storageOnly = randomUUID();
  const review = randomUUID();
  const secret = token();
  for (const [id, role] of [
    [owner, 'agent'],
    [writer, 'buyer'],
    [rater, 'buyer'],
  ]) {
    await db.query(
      `INSERT INTO users(id,email,password_hash,display_name,role,registration_approval_state,email_verified_at,phone_verified_at)
       VALUES($1,$2,'fixture','Test',$3,'approved',now(),now())`,
      [id, id + '@test.invalid', role],
    );
  }
  await acceptFixtureDocuments(db, owner);
  await db.query(
    `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
     VALUES($1,$2,$3,now()+interval '1 hour')`,
    [owner, hash(secret), hash(token())],
  );
  const name = 'Сверка приватности ' + profile;
  await db.query(
    `INSERT INTO public_professional_profiles(id,agent_id,display_name,published_at)
     VALUES($1,$2,$3,now())`,
    [profile, owner, name],
  );
  await db.query(
    "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow')",
    [profile],
  );
  const image = await sharp({
    create: { width: 4, height: 4, channels: 3, background: '#006a91' },
  })
    .webp()
    .toBuffer();
  await db.query(
    'INSERT INTO professional_certificates(id,profile_id,image) VALUES($1,$3,$4),($2,$3,$4)',
    [legacyPublic, legacyHidden, profile, image],
  );
  await db.query(
    `INSERT INTO professional_reviews(id,profile_id,author_id,author_name,rating,body,state,decided_at,decided_by)
     VALUES($1,$2,$3,'Автор отзыва',4,'Опубликованный текст.','approved',now(),$4)`,
    [review, profile, writer, owner],
  );

  // The legacy reader supports both schemas. Today's HTTP API requires the
  // complete schema and must not run before the real upgrade has finished.
  const adapter = new Database();
  t.after(() => adapter.onModuleDestroy());
  const inline = (id: string | null = null) =>
    publicCertificateRows<{ id: string; image: Buffer }>(
      adapter,
      (predicate) =>
        `SELECT cert.id,cert.image FROM professional_certificates cert
         WHERE cert.profile_id=$1 AND ($2::uuid IS NULL OR cert.id=$2) AND ${predicate}
         ORDER BY cert.id`,
      [profile, id],
    );
  await t.test(
    'pre-106 schema exposes inline images and written ratings',
    async () => {
      assert.equal(
        (await db.query('SELECT max(name) AS name FROM schema_migrations'))
          .rows[0].name,
        '105_professional_profile_name.sql',
      );
      assert.deepEqual(
        (await inline()).map((row) => row.id),
        [legacyPublic, legacyHidden].sort(),
      );
      assert.deepEqual(await inline(legacyHidden), [
        { id: legacyHidden, image },
      ]);
      assert.deepEqual(
        (
          await db.query(
            `SELECT summary.* FROM public_professional_profiles p
         CROSS JOIN LATERAL (${publicProfessionalRating('p')}) summary WHERE p.id=$1`,
            [profile],
          )
        ).rows,
        [{ rating: 4, reviewCount: 1, writtenReviewCount: 1 }],
      );
    },
  );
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
  const detail = 'professionals/' + profile;
  const catalogue =
    'professionals?' + new URLSearchParams({ kind: 'agent', q: name });
  const certificate = (id: string) => detail + '/certificates/' + id;
  const reviewPage = (page: number) => detail + '/reviews?page=' + page;
  async function get<T>(path: string, authenticated = false): Promise<T> {
    const response = await fetch(
      base + path,
      authenticated ? { headers: { Authorization: 'Bearer ' + secret } } : {},
    );
    assert.equal(response.status, 200, path);
    return response.json() as Promise<T>;
  }
  async function savedProfile() {
    return (await get<{ profile: PublicProfile }>('professional-profile', true))
      .profile;
  }
  async function publicProfiles() {
    const { items } = await get<{ items: PublicProfile[] }>(catalogue);
    assert.equal(items.length, 1);
    return [items[0]!, await get<PublicProfile>(detail)];
  }
  async function expectInlineCertificate(id: string) {
    const response = await fetch(base + certificate(id));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
  }

  for (const result of await publicProfiles()) {
    assert.deepEqual(
      result.certificates.sort(),
      [legacyPublic, legacyHidden].sort(),
    );
    assert.equal(result.rating, 4);
    assert.equal(result.reviewCount, 1);
  }
  await expectInlineCertificate(legacyHidden);

  await db.query(
    'UPDATE professional_certificates SET published=false WHERE id=$1',
    [legacyHidden],
  );
  const key = 'profile-certificates/' + storageOnly + '.webp';
  await module.get(ObjectStorage).put(key, image, 'image/webp');
  assert.deepEqual(
    (
      await db.query(
        'INSERT INTO professional_certificates(id,profile_id,object_key) VALUES($1,$2,$3) RETURNING published',
        [storageOnly, profile, key],
      )
    ).rows,
    [{ published: false }],
  );
  await db.query(
    `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body,state,decided_at,decided_by)
     VALUES($1,$2,'Автор оценки',2,'','approved',now(),$3)`,
    [profile, rater, owner],
  );
  await db.query(
    'UPDATE public_professional_profiles SET show_rating=false WHERE id=$1',
    [profile],
  );
  for (const result of await publicProfiles()) {
    assert.deepEqual(result.certificates, [legacyPublic]);
    assert.equal(result.rating, null);
    assert.equal(result.reviewCount, 1);
    assert.equal(result.writtenReviewCount, 1);
  }
  await expectInlineCertificate(legacyPublic);
  for (const id of [legacyHidden, storageOnly])
    assert.equal((await fetch(base + certificate(id))).status, 404);
  type PublicReviews = {
    items: { id: string; text: string }[];
    rating: number | null;
    reviewCount: number;
    writtenReviewCount: number;
    hasMore: boolean;
  };
  const reviews = await get<PublicReviews>(reviewPage(1));
  assert.equal(reviews.rating, null);
  assert.equal(reviews.reviewCount, 1);
  assert.equal(reviews.hasMore, false);
  assert.deepEqual(
    reviews.items.map(({ id, text }) => ({ id, text })),
    [{ id: review, text: 'Опубликованный текст.' }],
  );
  assert.deepEqual((await get<PublicReviews>(reviewPage(2))).items, []);

  const own = await savedProfile();
  assert.deepEqual(
    own.certificates.sort(),
    [legacyPublic, legacyHidden, storageOnly].sort(),
  );
  assert.equal(own.rating, 3);
  assert.equal(own.reviewCount, 2);
  await db.query(
    'UPDATE professional_certificates SET published=true WHERE id=$1',
    [storageOnly],
  );
  await t.test(
    'post-107 legacy reader cannot reveal private or object-only documents',
    async () => {
      assert.deepEqual(await inline(), [{ id: legacyPublic, image }]);
      for (const id of [legacyHidden, storageOnly])
        assert.deepEqual(await inline(id), []);
    },
  );
  await expectInlineCertificate(storageOnly);
  assert.equal((await fetch(base + certificate(legacyHidden))).status, 404);
  for (const result of await publicProfiles())
    assert.deepEqual(
      result.certificates.sort(),
      [legacyPublic, storageOnly].sort(),
    );
  await db.query(
    'UPDATE public_professional_profiles SET show_rating=true WHERE id=$1',
    [profile],
  );
  const publicAndReviews = [
    ...(await publicProfiles()),
    await get<PublicReviews>(reviewPage(1)),
  ];
  for (const result of publicAndReviews) {
    assert.equal(result.rating, 3);
    assert.equal(result.reviewCount, 2);
    assert.equal(result.writtenReviewCount, 1);
  }
});
