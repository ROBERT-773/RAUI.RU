import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

type PublicProfile = {
  id: string;
  certificates: string[];
  rating: number | null;
  reviewCount: number;
};

test('rollback API preserves private certificates and ratings on both schema versions', async (t) => {
  const uri = new URL(process.env.TEST_DATABASE_URL ?? '');
  assert.ok(['127.0.0.1', 'localhost'].includes(uri.hostname));
  assert.match(uri.pathname, /^\/raui_test_[a-z\d_]+$/);
  assert.ok(
    process.env.DATABASE_URL === process.env.TEST_DATABASE_URL,
    'The fixture and API must use the same isolated database.',
  );
  const db = new Pool({ connectionString: uri.toString() });
  t.after(() => db.end());
  await migrate(db);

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

  // The statements model only the later schema differences this API must read.
  await db.query(`ALTER TABLE professional_reviews
    DROP CONSTRAINT professional_reviews_body_check,
    ADD CONSTRAINT professional_reviews_body_check CHECK (
      body = '' OR char_length(btrim(body)) BETWEEN 1 AND 2000
    );
    ALTER TABLE professional_certificates
      ALTER COLUMN image DROP NOT NULL,
      ADD COLUMN published boolean NOT NULL DEFAULT true,
      ADD COLUMN object_key text;
    ALTER TABLE professional_certificates ALTER COLUMN published SET DEFAULT false;`);
  await db.query(
    'UPDATE professional_certificates SET published=false WHERE id=$1',
    [legacyHidden],
  );
  await db.query(
    'INSERT INTO professional_certificates(id,profile_id,published,object_key) VALUES($1,$2,true,$3)',
    [storageOnly, profile, 'profile-certificates/' + storageOnly + '.pdf'],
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
  }
  await expectInlineCertificate(legacyPublic);
  for (const id of [legacyHidden, storageOnly])
    assert.equal((await fetch(base + certificate(id))).status, 404);
  type PublicReviews = {
    items: { id: string; text: string }[];
    rating: number | null;
    reviewCount: number;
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
    'UPDATE public_professional_profiles SET show_rating=true WHERE id=$1',
    [profile],
  );
  const publicAndReviews = [
    ...(await publicProfiles()),
    await get<PublicReviews>(reviewPage(1)),
  ];
  for (const result of publicAndReviews) {
    assert.equal(result.rating, 3);
    assert.equal(result.reviewCount, 1);
  }
});
