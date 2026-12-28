import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { ObjectStorage } from './modules/media/storage';
import { FeedPhotos } from './modules/professional/feed-photos';

function fixturePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ];
  const chunks = ['%PDF-1.4\n'];
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(chunks.join(''));
    chunks.push(`${index + 1} 0 obj\n${object}\nendobj\n`);
    return offset;
  });
  const xref = Buffer.byteLength(chunks.join(''));
  const entries = offsets
    .map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n')
    .join('');
  chunks.push(
    `xref\n0 5\n0000000000 65535 f \n${entries}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  return Buffer.from(chunks.join(''));
}

test('profile images follow editor permissions, public visibility, and versioned storage cleanup', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => db.end());
  const legacyProfile = randomUUID();
  const legacyCertificate = randomUUID();
  const legacyBytes = await sharp({
    create: { width: 20, height: 20, channels: 3, background: '#ffffff' },
  })
    .webp()
    .toBuffer();
  await t.test(
    '042, 107 and 108 preserve old published profiles and certificates',
    async () => {
      const oldMigrations = join(
        process.env.LOCAL_PRIVATE_DIR!,
        'profile-before-042',
      );
      const beforeCertificates = join(
        process.env.LOCAL_PRIVATE_DIR!,
        'profile-before-107',
      );
      await mkdir(oldMigrations, { recursive: true });
      await mkdir(beforeCertificates, { recursive: true });
      for (const filename of await readdir('migrations')) {
        if (/^\d+_.+\.sql$/.test(filename) && filename < '107_')
          await copyFile(
            join('migrations', filename),
            join(beforeCertificates, filename),
          );
        if (/^\d+_.+\.sql$/.test(filename) && filename < '042_')
          await copyFile(
            join('migrations', filename),
            join(oldMigrations, filename),
          );
      }
      await migrate(db, oldMigrations);
      const oldAgent = await user('agent');
      await db.query(
        "INSERT INTO public_professional_profiles(id,agent_id,display_name,published_at) VALUES($1,$2,'Прежний агент',now())",
        [legacyProfile, oldAgent.id],
      );
      await db.query(
        "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow')",
        [legacyProfile],
      );
      const read = () =>
        db.query(
          'SELECT to_jsonb(p) AS profile,r.region_code FROM public_professional_profiles p JOIN public_professional_regions r ON r.profile_id=p.id WHERE p.id=$1',
          [legacyProfile],
        );
      const before = (await read()).rows[0]!;
      await migrate(db, beforeCertificates);
      await db.query(
        'INSERT INTO professional_certificates(id,profile_id,image) VALUES($1,$2,$3)',
        [legacyCertificate, legacyProfile, legacyBytes],
      );
      await migrate(db);
      await migrate(db);
      assert.deepEqual((await read()).rows, [
        {
          ...before,
          profile: {
            ...before.profile,
            image_id: null,
            services: [],
            specializations: [],
            public_inn: null,
            about: '',
            show_rating: true,
            allow_chat: true,
            website_url: null,
            name_last: null,
            name_first: null,
            name_middle: null,
            experience_years: null,
          },
        },
      ]);
      assert.deepEqual(
        (
          await db.query(
            'SELECT published,media_type,title,object_key,image FROM professional_certificates WHERE id=$1',
            [legacyCertificate],
          )
        ).rows,
        [
          {
            published: true,
            media_type: 'image/webp',
            title: null,
            object_key: null,
            image: legacyBytes,
          },
        ],
      );
    },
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
  async function user(role: string) {
    const id = randomUUID(),
      secret = token();
    await db.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,registration_approval_state,email_verified_at,phone_verified_at) VALUES($1,$2,'fixture','Test',$3,'approved',now(),now())",
      [id, id + '@test.invalid', role],
    );
    await db.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [id, hash(secret), hash(token())],
    );
    return { id, secret };
  }
  function call(
    path: string,
    actor?: { secret: string },
    method = 'GET',
    body?: unknown,
  ) {
    return fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(actor ? { Authorization: 'Bearer ' + actor.secret } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const agent = await user('agent'),
    manager = await user('agency'),
    member = await user('agent');
  for (const actor of [agent, manager, member]) {
    await acceptFixtureDocuments(db, actor.id);
  }
  const org = randomUUID(),
    own = 'professional-profile',
    agency = own + '/agency/' + org;
  await db.query(
    "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Test','agency',$2)",
    [org, manager.id],
  );
  await db.query(
    "INSERT INTO memberships(organization_id,user_id,role,active) VALUES($1,$2,'owner',true),($1,$3,'member',true)",
    [org, manager.id, member.id],
  );
  const pixels = await sharp({
    create: {
      width: 640,
      height: 320,
      channels: 4,
      background: { r: 0, g: 20, b: 100, alpha: 0.5 },
    },
  })
    .png()
    .withMetadata()
    .toBuffer();
  const upload = {
    filename: 'identity.png',
    mime: 'image/png',
    base64: pixels.toString('base64'),
    expectedImageId: null as string | null,
  };
  const form = { name: 'Профиль', regionCodes: ['moscow'], published: false };
  assert.equal((await call(own + '/image', agent, 'PUT', upload)).status, 404);
  const create = await call(own, agent, 'PATCH', form);
  assert.equal(create.status, 200);
  const { id } = (await create.json()) as { id: string };
  const publicId = async () =>
    (
      (await (await call('professionals/' + id)).json()) as {
        imageId: string | null;
      }
    ).imageId;
  const added = await call(own + '/image', agent, 'PUT', upload);
  assert.equal(added.status, 200);
  const { imageId: first } = (await added.json()) as { imageId: string };
  const path = 'professionals/' + id + '/image/';
  assert.equal(
    (
      (await (await call(own, agent)).json()) as {
        profile: { imageId: string };
      }
    ).profile.imageId,
    first,
  );
  const res = await call(own + '/image/' + first, agent);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');
  assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  const img = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.deepEqual(
    [img.format, img.width, img.height, img.hasAlpha, img.exif],
    ['webp', 512, 256, true, undefined],
  );
  assert.equal((await call(own + '/image/' + first)).status, 401);
  assert.equal((await call(own + '/image/' + first, member)).status, 404);
  assert.equal((await call(path + first)).status, 404);
  assert.equal(
    (await call(own, agent, 'PATCH', { ...form, published: true })).status,
    200,
  );
  assert.equal(await publicId(), first);
  assert.equal((await call(path + first)).status, 200);
  assert.equal(
    (
      await call(own + '/image', agent, 'PUT', {
        ...upload,
        expectedImageId: first,
        base64: Buffer.from('invalid').toString('base64'),
      })
    ).status,
    400,
  );
  assert.equal((await call(own + '/image', agent, 'PUT', upload)).status, 409);
  const concurrent = await Promise.all(
    [1, 2].map(() =>
      call(own + '/image', agent, 'PUT', { ...upload, expectedImageId: first }),
    ),
  );
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  const replace = concurrent.find((r) => r.status === 200)!;
  const { imageId: second } = (await replace.json()) as { imageId: string };
  assert.notEqual(first, second);
  assert.equal(await publicId(), second);
  assert.equal((await call(path + first)).status, 404);
  assert.equal((await call(path + second)).status, 200);
  assert.equal(
    (await call(own + '/image/' + first, agent, 'DELETE')).status,
    409,
  );
  const storage = app.get(ObjectStorage),
    save = storage.put.bind(storage);
  const broken = t.mock.method(
    storage,
    'put',
    async (key: string, bytes: Buffer, mime: string) => {
      await save(key, bytes, mime);
      throw new Error('storage operation interrupted');
    },
  );
  assert.equal(
    (
      await call(own + '/image', agent, 'PUT', {
        ...upload,
        expectedImageId: second,
      })
    ).status,
    503,
  );
  broken.mock.restore();
  assert.equal((await call(path + second)).status, 200);
  await db.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
    agent.id,
  ]);
  assert.equal((await call(path + second)).status, 404);
  await db.query('UPDATE users SET phone_verified_at=now() WHERE id=$1', [
    agent.id,
  ]);
  assert.deepEqual(
    await (await call(own + '/image/' + second, agent, 'DELETE')).json(),
    { imageId: null },
  );
  assert.equal(await publicId(), null);
  assert.equal((await call(path + second)).status, 404);
  const orgProfile = await call(agency, manager, 'PATCH', {
    ...form,
    published: true,
  });
  assert.equal(orgProfile.status, 200);
  const orgId = ((await orgProfile.json()) as { id: string }).id;
  assert.equal(
    (await call(agency + '/image', member, 'PUT', upload)).status,
    403,
  );
  const orgRes = await call(agency + '/image', manager, 'PUT', upload);
  assert.equal(orgRes.status, 200);
  const logo = ((await orgRes.json()) as { imageId: string }).imageId;
  const publicLogo = 'professionals/' + orgId + '/image/' + logo;
  assert.equal((await call(publicLogo)).status, 200);
  await t.test(
    'a retired region hides the profile and public resources unless a valid region remains',
    async () => {
      const detail = 'professionals/' + orgId;
      const visibleInDirectory = async () => {
        const response = await call('professionals?kind=agency');
        assert.equal(response.status, 200);
        const { items } = (await response.json()) as {
          items: { id: string }[];
        };
        return items.some((item) => item.id === orgId);
      };
      await db.query(
        "INSERT INTO public_professional_regions(profile_id,region_code,district_names) VALUES($1,'retired_region',ARRAY['Скрытый район'])",
        [orgId],
      );
      try {
        const mixed = await call(detail);
        assert.equal(mixed.status, 200);
        const mixedProfile = (await mixed.json()) as {
          regionCodes: string[];
          districts: { regionCode: string }[];
        };
        assert.deepEqual(mixedProfile.regionCodes, ['moscow']);
        assert.ok(
          !mixedProfile.districts.some(
            (district) => district.regionCode === 'retired_region',
          ),
        );
        assert.equal(await visibleInDirectory(), true);
        assert.equal((await call(publicLogo)).status, 200);
        await db.query(
          "DELETE FROM public_professional_regions WHERE profile_id=$1 AND region_code='moscow'",
          [orgId],
        );
        for (const url of [detail, publicLogo, detail + '/reviews'])
          assert.equal((await call(url)).status, 404, url);
        assert.equal(await visibleInDirectory(), false);
        assert.equal(
          (
            (await (await call(agency, manager)).json()) as {
              profile: { visible: boolean };
            }
          ).profile.visible,
          false,
        );
      } finally {
        await db.query(
          "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow') ON CONFLICT DO NOTHING",
          [orgId],
        );
        await db.query(
          "DELETE FROM public_professional_regions WHERE profile_id=$1 AND region_code='retired_region'",
          [orgId],
        );
      }
      assert.equal((await call(publicLogo)).status, 200);
    },
  );
  await t.test(
    'an agency owner can opt into a personal portrait independently of the company logo',
    async (t) => {
      assert.equal(
        (await call(own, manager, 'PATCH', { ...form, published: true }))
          .status,
        400,
      );
      const created = await call(own, manager, 'PATCH', {
        ...form,
        name: 'Мария Соколова',
        expectedProfileVersion: null,
      });
      assert.equal(created.status, 200);
      const personal = (await created.json()) as {
        id: string;
        published: boolean;
        profileVersion: string;
      };
      assert.notEqual(personal.id, orgId);
      assert.equal(personal.published, false);
      const put = await call(own + '/image', manager, 'PUT', upload);
      assert.equal(put.status, 200);
      const portrait = ((await put.json()) as { imageId: string }).imageId;
      assert.notEqual(portrait, logo);
      const guest = 'professionals/' + personal.id + '/image/' + portrait;
      assert.equal((await call(guest)).status, 404);
      assert.equal(
        (await call(own + '/image/' + portrait, manager)).status,
        200,
      );
      assert.equal((await call(own + '/image/' + logo, manager)).status, 404);
      assert.equal(
        (await call(agency + '/image/' + portrait, manager)).status,
        404,
      );
      await t.test(
        'stale tabs cannot replace or publish a newer owner draft',
        async () => {
          const read = async () => {
            const response = await call(own, manager);
            assert.equal(response.status, 200);
            return (
              (await response.json()) as {
                profile: {
                  profileVersion: string;
                  about: string;
                  regionCodes: string[];
                  imageId: string;
                  published: boolean;
                };
              }
            ).profile;
          };
          const draft = { name: 'Мария Соколова', regionCodes: ['moscow'] };
          const { profileVersion } = await read();
          assert.match(profileVersion, /^[0-9a-f]{64}$/);
          assert.equal(profileVersion, personal.profileVersion);
          const conflict = async (response: Response) => {
            assert.equal(response.status, 409);
            const body = (await response.json()) as { code: string };
            assert.equal(body.code, 'professional_profile_changed');
          };
          await conflict(
            await call(own, manager, 'PATCH', {
              ...draft,
              expectedProfileVersion: null,
            }),
          );
          const edits = [
            { ...draft, about: 'Аренда' },
            { ...draft, about: 'Продажа', regionCodes: [] },
          ];
          const responses = await Promise.all(
            edits.map((edit) =>
              call(own, manager, 'PATCH', {
                ...edit,
                expectedProfileVersion: profileVersion,
              }),
            ),
          );
          const winner = responses.findIndex((response) => response.ok);
          assert.notEqual(winner, -1);
          await conflict(responses[1 - winner]!);
          const saved = await read();
          assert.notEqual(saved.profileVersion, profileVersion);
          assert.equal(saved.about, edits[winner]!.about);
          assert.deepEqual(saved.regionCodes, edits[winner]!.regionCodes);
          assert.equal(saved.imageId, portrait);
          await conflict(
            await call(own + '/publication', manager, 'PATCH', {
              published: true,
              expectedProfileVersion: profileVersion,
            }),
          );
          assert.equal((await read()).published, false);
        },
      );
      // A publication before the account became an agency is not the owner's consent.
      await db.query(
        'UPDATE public_professional_profiles SET published_at=now() WHERE id=$1',
        [personal.id],
      );
      assert.equal((await call(guest)).status, 404);
      const old = await call(own, manager);
      assert.equal(
        ((await old.json()) as { profile: { published: boolean } }).profile
          .published,
        false,
      );
      const saveDraft = await call(own, manager, 'PATCH', {
        name: 'Мария Соколова',
        regionCodes: [],
      });
      assert.equal(saveDraft.status, 200);
      assert.equal((await call(guest)).status, 404);
      assert.equal(
        (
          await call(own, manager, 'PATCH', {
            name: 'Мария Соколова',
            regionCodes: ['moscow'],
          })
        ).status,
        200,
      );
      const publish = (expectedImageId?: string | null) =>
        call(own + '/publication', manager, 'PATCH', {
          published: true,
          expectedImageId,
        });
      await db.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
        manager.id,
      ]);
      assert.equal((await publish(null)).status, 403);
      await db.query('UPDATE users SET phone_verified_at=now() WHERE id=$1', [
        manager.id,
      ]);
      await t.test('only the reviewed portrait may be published', async () => {
        assert.equal((await publish('invalid')).status, 400);
        for (const unseen of [null, logo]) {
          const response = await publish(unseen);
          assert.equal(response.status, 409);
          const body = (await response.json()) as { code: string };
          assert.equal(body.code, 'professional_profile_changed');
          assert.equal((await call(guest)).status, 404);
        }
        assert.equal((await publish(portrait)).status, 200);
      });
      assert.equal((await call(guest)).status, 200);
      assert.equal((await publish()).status, 200);
      assert.equal(
        (
          await call(own, manager, 'PATCH', {
            name: 'Мария Соколова',
            regionCodes: ['moscow'],
          })
        ).status,
        200,
      );
      assert.equal((await call(guest)).status, 200);
      assert.equal(
        (
          await db.query(
            "SELECT id FROM audit_events WHERE entity_type='professional_profile' AND entity_id=$1 AND action='professional.owner.published'",
            [personal.id],
          )
        ).rows.length,
        1,
      );
      const other = await user('agency');
      await acceptFixtureDocuments(db, other.id);
      await db.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'admin')",
        [org, other.id],
      );
      assert.equal((await call(own, other)).status, 403);
      assert.equal((await call(own, other, 'PATCH', form)).status, 403);
      assert.equal(
        (await call(own + '/image', other, 'PUT', upload)).status,
        403,
      );
      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [org, manager.id],
      );
      assert.equal((await call(guest)).status, 404);
      assert.equal((await call(own, manager)).status, 403);
      assert.equal(
        (await call(own + '/image/' + portrait, manager)).status,
        403,
      );
      assert.equal((await publish()).status, 403);
      assert.equal((await call(publicLogo)).status, 404);
      assert.equal((await call('professionals/' + orgId)).status, 404);
      await db.query(
        'UPDATE memberships SET active=true WHERE organization_id=$1 AND user_id=$2',
        [org, manager.id],
      );
      assert.equal(
        (
          await call(own + '/publication', manager, 'PATCH', {
            published: false,
            expectedImageId: null,
          })
        ).status,
        200,
      );
      assert.equal((await call(guest)).status, 404);
      assert.equal((await call(publicLogo)).status, 200);
      assert.deepEqual(
        (
          await db.query(
            'SELECT u.role,m.role AS membership FROM users u JOIN memberships m ON m.user_id=u.id WHERE u.id=$1 AND m.organization_id=$2',
            [manager.id, org],
          )
        ).rows,
        [{ role: 'agency', membership: 'owner' }],
      );
    },
  );
  const revoked = t.mock.method(
    storage,
    'put',
    async (key: string, bytes: Buffer, mime: string) => {
      await save(key, bytes, mime);
      await db.query(
        'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
        [org, manager.id],
      );
    },
  );
  assert.equal(
    (
      await call(agency + '/image', manager, 'PUT', {
        ...upload,
        expectedImageId: logo,
      })
    ).status,
    403,
  );
  revoked.mock.restore();
  assert.equal((await call(publicLogo)).status, 404);
  assert.equal((await call(agency + '/image/' + logo, manager)).status, 403);
  assert.equal(
    (await call(agency + '/image/' + logo, manager, 'DELETE')).status,
    403,
  );
  await db.query('UPDATE organizations SET active=false WHERE id=$1', [org]);
  assert.equal((await call(publicLogo)).status, 404);
  const keys = (
    await db.query<{ object_keys: string[] }>(
      'SELECT object_keys FROM professional_photo_cleanup',
    )
  ).rows.flatMap((row) => row.object_keys);
  assert.ok(keys.length >= 3);
  assert.ok(!keys.includes('profile-images/' + logo + '.webp'));
  const worker = app.get(FeedPhotos);
  const remove = storage.delete.bind(storage);
  const retry = keys[0]!;
  const unavailable = t.mock.method(storage, 'delete', async (key: string) => {
    if (key === retry) throw new Error('storage unavailable');
    await remove(key);
  });
  await worker.cleanup();
  unavailable.mock.restore();
  assert.equal(
    (
      await db.query(
        'SELECT media_id FROM professional_photo_cleanup WHERE $1=ANY(object_keys)',
        [retry],
      )
    ).rowCount,
    1,
  );
  await db.query(
    'UPDATE professional_photo_cleanup SET available_at=now() WHERE $1=ANY(object_keys)',
    [retry],
  );
  await worker.cleanup();
  for (const key of keys) await assert.rejects(storage.get(key));
  assert.ok((await storage.get('profile-images/' + logo + '.webp')).length > 0);

  await t.test(
    'certificates stay private by default, publish explicitly and retire privately stored objects',
    async (t) => {
      type Document = {
        id: string;
        published: boolean;
        mediaType: 'image/webp' | 'application/pdf';
        title: string | null;
      };
      type ProfileDocuments = {
        certificates: string[];
        certificateDocuments: Document[];
      };
      async function read<T>(response: Response, status = 200) {
        assert.equal(response.status, status);
        return response.json() as Promise<T>;
      }
      const certificates = own + '/certificates';
      const orgCertificates = agency + '/certificates';
      const publicProfile = 'professionals/' + id;
      const publicCertificates = publicProfile + '/certificates';
      const oldPublic = 'professionals/' + legacyProfile;
      const oldResponse = await call(
        oldPublic + '/certificates/' + legacyCertificate,
      );
      assert.equal(oldResponse.status, 200);
      assert.equal(oldResponse.headers.get('content-type'), 'image/webp');
      assert.deepEqual(
        Buffer.from(await oldResponse.arrayBuffer()),
        legacyBytes,
      );
      const old = await read<ProfileDocuments>(await call(oldPublic));
      assert.deepEqual(old.certificates, [legacyCertificate]);
      assert.deepEqual(old.certificateDocuments, [
        {
          id: legacyCertificate,
          published: true,
          mediaType: 'image/webp',
          title: null,
        },
      ]);

      const pdf = fixturePdf();
      const pdfInput = {
        filename: 'original-private-name.pdf',
        mime: 'application/pdf',
        base64: pdf.toString('base64'),
        title: '  Документ  ',
      };
      const imageInput = {
        filename: upload.filename,
        mime: upload.mime,
        base64: upload.base64,
      };
      for (const invalid of [
        { ...pdfInput, filename: 'wrong.png' },
        {
          ...pdfInput,
          base64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
        },
        {
          ...pdfInput,
          base64: Buffer.from(
            pdf.toString().replace(/startxref\n\d+/, 'startxref\n10'),
          ).toString('base64'),
        },
        { ...pdfInput, base64: pixels.toString('base64') },
        { ...pdfInput, title: 'а'.repeat(81) },
        { ...pdfInput, published: true },
      ])
        assert.equal(
          (await call(certificates, agent, 'POST', invalid)).status,
          400,
        );
      assert.equal(
        (await call(certificates, undefined, 'POST', pdfInput)).status,
        401,
      );
      const attachment = await read<Document>(
        await call(certificates, agent, 'POST', pdfInput),
        201,
      );
      const photo = await read<Document>(
        await call(certificates, agent, 'POST', imageInput),
        201,
      );
      assert.deepEqual(attachment, {
        id: attachment.id,
        published: false,
        mediaType: 'application/pdf',
        title: 'Документ',
      });
      assert.deepEqual(photo, {
        id: photo.id,
        published: false,
        mediaType: 'image/webp',
        title: null,
      });
      const pdfKey = `profile-certificates/${attachment.id}.pdf`;
      const imageKey = `profile-certificates/${photo.id}.webp`;
      assert.deepEqual(
        (
          await db.query(
            'SELECT image,object_key FROM professional_certificates WHERE id=$1',
            [attachment.id],
          )
        ).rows,
        [{ image: null, object_key: pdfKey }],
      );
      assert.deepEqual(await storage.get(pdfKey), pdf);
      assert.equal(
        (await call(publicCertificates + '/' + attachment.id)).status,
        404,
      );
      assert.equal(
        (await call(certificates + '/' + attachment.id)).status,
        401,
      );
      assert.equal(
        (await call(certificates + '/' + attachment.id, member)).status,
        404,
      );
      const my = await read<{ profile: ProfileDocuments }>(
        await call(own, agent),
      );
      assert.deepEqual(
        my.profile.certificates.sort(),
        [attachment.id, photo.id].sort(),
      );
      assert.deepEqual(
        my.profile.certificateDocuments.sort((a, b) =>
          a.id.localeCompare(b.id),
        ),
        [attachment, photo].sort((a, b) => a.id.localeCompare(b.id)),
      );
      assert.deepEqual(
        (await read<ProfileDocuments>(await call(publicProfile)))
          .certificateDocuments,
        [],
      );
      const ownPdf = await call(certificates + '/' + attachment.id, agent);
      assert.equal(ownPdf.status, 200);
      assert.equal(ownPdf.headers.get('content-type'), 'application/pdf');
      assert.equal(
        ownPdf.headers.get('content-disposition'),
        'attachment; filename="certificate.pdf"',
      );
      assert.equal(ownPdf.headers.get('cache-control'), 'private, no-store');
      assert.equal(ownPdf.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await ownPdf.arrayBuffer()), pdf);
      const ownImage = await call(certificates + '/' + photo.id, agent);
      assert.equal(ownImage.status, 200);
      assert.equal(ownImage.headers.get('content-type'), 'image/webp');
      assert.equal(ownImage.headers.get('content-disposition'), null);
      assert.equal(
        (await sharp(Buffer.from(await ownImage.arrayBuffer())).metadata())
          .exif,
        undefined,
      );

      const visibility = (published: boolean) =>
        call(certificates + '/' + attachment.id, agent, 'PATCH', { published });
      const published = { ...attachment, published: true };
      assert.deepEqual(await read<Document>(await visibility(true)), published);
      assert.deepEqual(await read<Document>(await visibility(true)), published);
      const visible = await read<ProfileDocuments>(await call(publicProfile));
      assert.deepEqual(visible.certificates, [attachment.id]);
      assert.deepEqual(visible.certificateDocuments, [published]);
      const directory = await read<{
        items: ({ id: string } & ProfileDocuments)[];
      }>(await call('professionals?kind=agent&regionCode=moscow'));
      assert.deepEqual(
        directory.items.find((item) => item.id === id)?.certificateDocuments,
        [published],
      );
      assert.equal(
        (
          await call(
            'professionals/' + legacyProfile + '/certificates/' + attachment.id,
          )
        ).status,
        404,
      );
      assert.equal(
        (await call(publicCertificates + '/' + photo.id)).status,
        404,
      );
      const publicPdf = await call(publicCertificates + '/' + attachment.id);
      assert.equal(publicPdf.status, 200);
      assert.equal(
        publicPdf.headers.get('content-disposition'),
        'attachment; filename="certificate.pdf"',
      );
      assert.deepEqual(Buffer.from(await publicPdf.arrayBuffer()), pdf);
      assert.equal(
        (await call(own + '/publication', agent, 'PATCH', { published: false }))
          .status,
        200,
      );
      assert.equal(
        (await call(publicCertificates + '/' + attachment.id)).status,
        404,
      );
      assert.equal(
        (await call(certificates + '/' + attachment.id, agent)).status,
        200,
      );
      assert.equal(
        (await call(own + '/publication', agent, 'PATCH', { published: true }))
          .status,
        200,
      );

      const originalGet = storage.get.bind(storage);
      const hideWhileReading = t.mock.method(
        storage,
        'get',
        async (key: string) => {
          const bytes = await originalGet(key);
          if (key === pdfKey)
            assert.equal((await visibility(false)).status, 200);
          return bytes;
        },
      );
      try {
        assert.equal(
          (await call(publicCertificates + '/' + attachment.id)).status,
          404,
        );
      } finally {
        hideWhileReading.mock.restore();
      }
      assert.deepEqual(
        (await read<ProfileDocuments>(await call(publicProfile))).certificates,
        [],
      );
      assert.deepEqual(
        await read<Document>(await visibility(false)),
        attachment,
      );

      await db.query('UPDATE organizations SET active=true WHERE id=$1', [org]);
      await db.query(
        'UPDATE memberships SET active=true WHERE organization_id=$1 AND user_id=$2',
        [org, manager.id],
      );
      const agencyDocument = await read<Document>(
        await call(orgCertificates, manager, 'POST', pdfInput),
        201,
      );
      const agencyKey = `profile-certificates/${agencyDocument.id}.pdf`;
      const agencyDocumentPath = orgCertificates + '/' + agencyDocument.id;
      const publicAgencyCertificate =
        'professionals/' + orgId + '/certificates/' + agencyDocument.id;
      for (const method of ['GET', 'PATCH', 'DELETE'])
        assert.equal(
          (
            await call(
              agencyDocumentPath,
              member,
              method,
              method === 'PATCH' ? { published: true } : undefined,
            )
          ).status,
          403,
        );
      assert.equal((await call(agencyDocumentPath, manager)).status, 200);
      assert.equal((await call(publicAgencyCertificate)).status, 404);
      await read<Document>(
        await call(agencyDocumentPath, manager, 'PATCH', { published: true }),
      );
      assert.equal((await call(publicAgencyCertificate)).status, 200);
      assert.equal(
        (await call(certificates + '/' + agencyDocument.id, agent)).status,
        404,
      );

      let interruptedKey = '';
      const interrupted = t.mock.method(
        storage,
        'put',
        async (key: string, bytes: Buffer, mime: string) => {
          interruptedKey = key;
          await save(key, bytes, mime);
          throw new Error('test interrupted storage after writing');
        },
      );
      try {
        assert.equal(
          (await call(certificates, agent, 'POST', pdfInput)).status,
          503,
        );
      } finally {
        interrupted.mock.restore();
      }
      assert.ok(interruptedKey);
      assert.ok(await storage.exists(interruptedKey));
      assert.equal(
        (
          await db.query(
            'SELECT 1 FROM professional_certificates WHERE object_key=$1',
            [interruptedKey],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await db.query(
            'SELECT 1 FROM professional_photo_cleanup WHERE $1=ANY(object_keys)',
            [interruptedKey],
          )
        ).rowCount,
        1,
      );

      const revocation = t.mock.method(
        storage,
        'put',
        async (key: string, bytes: Buffer, mime: string) => {
          await save(key, bytes, mime);
          await db.query(
            'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
            [org, manager.id],
          );
        },
      );
      try {
        assert.equal(
          (await call(orgCertificates, manager, 'POST', pdfInput)).status,
          403,
        );
        assert.equal((await call(agencyDocumentPath, manager)).status, 403);
      } finally {
        revocation.mock.restore();
      }
      assert.equal((await call(publicAgencyCertificate)).status, 404);

      const deleting = certificates + '/' + attachment.id;
      for (const attempt of [1, 2]) {
        assert.deepEqual(
          await read(await call(deleting, agent, 'DELETE')),
          { removed: true },
          `attempt ${attempt}`,
        );
      }
      assert.equal((await visibility(true)).status, 404);
      assert.equal((await call(deleting, agent)).status, 404);
      await db.query('DELETE FROM public_professional_profiles WHERE id=$1', [
        orgId,
      ]);
      assert.equal((await call(publicAgencyCertificate)).status, 404);
      const deleteFails = t.mock.method(
        storage,
        'delete',
        async (key: string) => {
          if (key === pdfKey) throw new Error('test cannot delete');
          await remove(key);
        },
      );
      try {
        await worker.cleanup();
      } finally {
        deleteFails.mock.restore();
      }
      assert.equal(await storage.exists(pdfKey), true);
      assert.equal(
        (
          await db.query(
            'SELECT 1 FROM professional_photo_cleanup WHERE $1=ANY(object_keys)',
            [pdfKey],
          )
        ).rowCount,
        1,
      );
      await db.query(
        'UPDATE professional_photo_cleanup SET available_at=now() WHERE $1=ANY(object_keys)',
        [pdfKey],
      );
      await worker.cleanup();
      assert.equal(await storage.exists(pdfKey), false);
      assert.equal(await storage.exists(agencyKey), false);
      assert.equal(await storage.exists(interruptedKey), false);
      assert.equal(await storage.exists(imageKey), true);

      await db.query(
        'INSERT INTO professional_certificates(profile_id,image) SELECT $1,$2 FROM generate_series(1,8)',
        [id, legacyBytes],
      );
      const concurrent = await Promise.all(
        [1, 2].map(() => call(certificates, agent, 'POST', pdfInput)),
      );
      assert.deepEqual(
        concurrent.map((response) => response.status).sort(),
        [201, 409],
      );
      assert.equal(
        (
          await db.query(
            'SELECT count(*)::int AS count FROM professional_certificates WHERE profile_id=$1',
            [id],
          )
        ).rows[0].count,
        10,
      );
    },
  );
});
