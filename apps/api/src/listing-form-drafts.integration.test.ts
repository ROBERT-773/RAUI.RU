import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { Administration } from './modules/admin/admin';

test('seller can search and page private draft summaries, resume and remove an unchanged unfinished form', async (context) => {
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
    const origin = await app.getUrl();
    const route = '/v1/account/listing-drafts';
    async function account(phone: string) {
      const id = randomUUID(),
        secret = token();
      await pool.query(
        "INSERT INTO users(id,email,password_hash,display_name,role,phone,email_verified_at,phone_verified_at) VALUES($1,$2,'fixture','Test','agent',$3,now(),now())",
        [id, id + '@example.test', phone],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
        [id, hash(secret), hash(token())],
      );
      return { id, secret };
    }
    const me = await account('+79999061101'),
      other = await account('+79999061102');
    function request(
      path: string,
      session = me,
      method = 'GET',
      body?: unknown,
    ) {
      return fetch(origin + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + session.secret,
          'Idempotency-Key': randomUUID(),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    const form = {
      step: 1,
      category: 'apartment',
      deal: 'sale',
      region: 'moscow',
      organizationId: '',
      locality: 'Москва',
      address: 'Тверская 17',
      longitude: '',
      latitude: '',
      attributes: { area: '55', floor: '3', private_note: 'Служебная метка' },
      price: '12000000',
      title: 'Светлая квартира',
      terms: { details: 'private' },
      externalMedia: {
        videoUrl: 'https://',
        virtualTourUrl: 'https://tour.example.com/draft',
      },
    };
    const limitError = { code: 'LISTING_DRAFT_LIMIT_EXCEEDED', limit: 10 };
    await context.test(
      'ten drafts share one limit across routes and existing drafts remain editable',
      async () => {
        const owner = await account('+79999061103');
        const property = await request('/v1/properties', owner, 'POST', {
          category: 'apartment',
          address: {
            formatted: 'Москва Тверская 17',
            locality: 'Москва',
            longitude: 37.6,
            latitude: 55.7,
          },
          attributes: { area: 55, kitchen_area: 10 },
        });
        assert.equal(property.status, 201, await property.clone().text());
        const { id: propertyId } = (await property.json()) as { id: string };
        const listing = {
          accountUserId: owner.id,
          propertyId,
          dealType: 'sale',
          title: 'Квартира на Тверской',
          price: 1000000,
        };
        const direct = await request('/v1/listings', owner, 'POST', listing);
        assert.equal(direct.status, 201, await direct.clone().text());
        const listingDraft = (await direct.json()) as {
          id: string;
          version: number;
        };
        const savedForm = { accountUserId: owner.id, version: 0, form };
        for (let i = 0; i < 8; i++) {
          const saved = await request(
            route + '/' + randomUUID(),
            owner,
            'PUT',
            savedForm,
          );
          assert.equal(saved.status, 200, await saved.clone().text());
        }

        const attempts = await Promise.all(
          [randomUUID(), randomUUID()].map(async (id) => ({
            id,
            response: await request(route + '/' + id, owner, 'PUT', savedForm),
          })),
        );
        assert.deepEqual(
          attempts.map(({ response }) => response.status).sort(),
          [200, 409],
        );
        const accepted = attempts.find(({ response }) => response.ok)!;
        const rejected = attempts.find(({ response }) => !response.ok)!;
        assert.deepEqual(await rejected.response.json(), limitError);
        const extraListing = await request(
          '/v1/listings',
          owner,
          'POST',
          listing,
        );
        assert.equal(
          extraListing.status,
          409,
          await extraListing.clone().text(),
        );
        assert.deepEqual(await extraListing.json(), limitError);

        const acceptedDraft = (await accepted.response.json()) as {
          version: number;
        };
        const acceptedPath = route + '/' + accepted.id;
        const replay = await request(acceptedPath, owner, 'PUT', savedForm);
        assert.equal(replay.status, 200, await replay.clone().text());
        assert.deepEqual(await replay.json(), acceptedDraft);
        const edit = await request(acceptedPath, owner, 'PUT', {
          ...savedForm,
          version: acceptedDraft.version,
          form: { ...form, title: 'Обновлённый черновик' },
        });
        assert.equal(edit.status, 200, await edit.clone().text());
        const edited = (await edit.json()) as { version: number };
        const listingEdit = await request(
          '/v1/listings/' + listingDraft.id,
          owner,
          'PATCH',
          {
            version: listingDraft.version,
            title: 'Обновлённая квартира',
          },
        );
        assert.equal(listingEdit.status, 200, await listingEdit.clone().text());

        const remove = await request(acceptedPath, owner, 'DELETE', {
          version: edited.version,
        });
        assert.equal(remove.status, 204, await remove.clone().text());
        const retry = await request(
          route + '/' + rejected.id,
          owner,
          'PUT',
          savedForm,
        );
        assert.equal(retry.status, 200, await retry.clone().text());
      },
    );
    const rows = Array.from({ length: 47 }, (_, i) => ({
      id: randomUUID(),
      owner_id: me.id,
      form: {
        ...form,
        deal: i === 46 ? 'long_rent' : 'sale',
        title: i === 46 ? 'Вид на парк' : form.title,
      },
    }));
    await pool.query(
      `INSERT INTO listing_form_drafts(id,owner_id,form,updated_at)
      SELECT id,owner_id,form,'2026-01-15T12:34:56.123456Z'::timestamptz FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,owner_id uuid,form jsonb)`,
      [JSON.stringify(rows)],
    );
    const foreign = randomUUID();
    assert.equal(
      (await request(route + '/' + foreign, other, 'PUT', { version: 0, form }))
        .status,
      200,
    );
    type Page = {
      items: {
        id: string;
        version: number;
        updated_at: string;
        form: Record<string, unknown>;
      }[];
      next: string | null;
    };
    async function getPage(params: URLSearchParams) {
      const result = await request(route + '/page?' + params);
      assert.equal(result.status, 200, await result.clone().text());
      return (await result.json()) as Page;
    }
    const all: string[] = [];
    let after: string | null = null;
    const sizes: number[] = [];
    do {
      const params = new URLSearchParams();
      if (after) params.set('after', after);
      const page: Page = await getPage(params);
      sizes.push(page.items.length);
      for (const item of page.items) {
        assert.equal(item.updated_at, '2026-01-15T12:34:56.123456Z');
        assert.deepEqual(item.form.attributes, { area: '55', floor: '3' });
        assert.equal(item.form.terms, undefined);
        assert.equal(item.form.externalMedia, undefined);
        all.push(item.id);
      }
      after = page.next;
    } while (after && sizes.length < 5);
    assert.deepEqual(sizes, [20, 20, 7]);
    assert.deepEqual(all, rows.map((r) => r.id).sort());
    assert.equal(
      ((await (await request(route)).json()) as unknown[]).length,
      20,
    );
    const target = rows[46]!.id;
    for (const q of ['тверская', 'МОСКВА', 'парк', target.toUpperCase()]) {
      const matches = await getPage(
        new URLSearchParams({ q, deal: 'rent', status: 'draft' }),
      );
      assert.deepEqual(
        matches.items.map((row) => row.id),
        [target],
      );
    }
    assert.deepEqual(
      (await getPage(new URLSearchParams({ status: 'published' }))).items,
      [],
    );
    assert.equal((await request(route + '/page?limit=101')).status, 400);
    assert.equal(
      (await request(route + '/page?after=not-a-cursor')).status,
      400,
    );
    assert.equal((await request(route + '/' + target, other)).status, 404);
    assert.equal(
      (await request(route + '/' + target, other, 'DELETE', { version: 1 }))
        .status,
      404,
    );
    const detail = (await (await request(route + '/' + target)).json()) as {
      form: typeof form;
    };
    assert.deepEqual(detail.form, rows[46]!.form);
    assert.equal(
      (await request(route + '/' + target, me, 'DELETE', {})).status,
      400,
    );
    assert.equal(
      (await request(route + '/' + target, me, 'DELETE', { version: 3 }))
        .status,
      409,
    );
    assert.equal(
      (await request(route + '/' + target, me, 'DELETE', { version: 1 }))
        .status,
      204,
    );
    assert.equal((await request(route + '/' + target)).status, 404);
    assert.deepEqual(
      (await getPage(new URLSearchParams({ q: target }))).items,
      [],
    );
    assert.equal((await request(route + '/' + foreign, other)).status, 200);
    const completed = rows[0]!.id;
    const savedPreference = await request(route + '/' + completed, me, 'PUT', {
      version: 1,
      form: { ...form, terms: { ...form.terms, onlineShowing: true } },
    });
    assert.equal(
      savedPreference.status,
      200,
      await savedPreference.clone().text(),
    );
    const legacySave = await request(route + '/' + completed, me, 'PUT', {
      version: 2,
      form: { ...form, title: 'Квартира рядом с парком' },
    });
    assert.equal(legacySave.status, 200, await legacySave.clone().text());
    const resumed = (await legacySave.json()) as {
      version: number;
      form: { terms: unknown };
    };
    assert.deepEqual(resumed.form.terms, {
      ...form.terms,
      onlineShowing: true,
    });
    const gallery = {
      videoUrl: 'https://video.example.com/watch/17',
      virtualTourUrl: 'https://tour.example.com/view/17',
    };
    const linked = await request('/v1/listings', me, 'POST', {
      property: {
        category: 'apartment',
        address: {
          formatted: 'Москва Тверская 17',
          locality: 'Москва',
          longitude: 37.6,
          latitude: 55.7,
        },
        attributes: { area: 55, kitchen_area: 10 },
      },
      dealType: 'sale',
      title: 'Квартира на Тверской',
      price: 1000000,
      terms: { negotiable: true },
      externalMedia: gallery,
      formDraft: { id: completed, version: resumed.version },
    });
    assert.equal(linked.status, 201, await linked.clone().text());
    const publishedDraft = (await linked.json()) as {
      id: string;
      version: number;
      externalMedia: unknown;
      terms: unknown;
    };
    assert.deepEqual(publishedDraft.externalMedia, gallery);
    assert.deepEqual(publishedDraft.terms, {
      negotiable: true,
      onlineShowing: true,
    });
    assert.equal(
      (await request(route + '/' + completed, me, 'DELETE', { version: 1 }))
        .status,
      409,
    );
    assert.equal((await request(route + '/' + completed)).status, 404);
    assert.equal(
      (await request('/v1/listings/' + publishedDraft.id)).status,
      200,
    );
    const listingPath = '/v1/listings/' + publishedDraft.id;
    const asPublic = () => fetch(origin + listingPath + '/public');
    const edit = (version: number, fields: Record<string, unknown>) =>
      request(listingPath, me, 'PATCH', { version, ...fields });
    assert.equal((await asPublic()).status, 404);
    assert.equal((await request(listingPath, other)).status, 403);
    assert.equal(
      (
        await edit(publishedDraft.version, {
          externalMedia: { videoUrl: 'http://invalid.test' },
        })
      ).status,
      400,
    );
    const adjusted = await edit(publishedDraft.version, {
      terms: { negotiable: false },
    });
    assert.equal(adjusted.status, 200);
    const current = (await adjusted.json()) as {
      version: number;
      externalMedia: unknown;
      terms: unknown;
    };
    assert.deepEqual(current.externalMedia, gallery);
    assert.deepEqual(current.terms, { negotiable: false, onlineShowing: true });
    assert.equal(
      (
        await edit(publishedDraft.version, {
          externalMedia: { videoUrl: null },
        })
      ).status,
      409,
    );
    // Set up a reviewed public version without manufacturing photos or sending the test listing through a feed.
    await pool.query(
      "UPDATE listings SET status='published',published_at=now(),version=version+1 WHERE id=$1",
      [publishedDraft.id],
    );
    const pub = await asPublic();
    assert.equal(pub.status, 200);
    assert.doesNotMatch(await pub.clone().text(), /onlineShowing/);
    const detailPublic = (await pub.json()) as {
      externalMedia: unknown;
      media: unknown[];
    };
    assert.deepEqual(detailPublic.externalMedia, gallery);
    assert.equal(detailPublic.media.length, 0);
    assert.equal(
      (await edit(current.version + 1, { externalMedia: { videoUrl: null } }))
        .status,
      409,
    );
    assert.deepEqual(
      ((await (await asPublic()).json()) as { externalMedia: unknown })
        .externalMedia,
      gallery,
    );
    const paused = await request(listingPath + '/transitions', me, 'POST', {
      version: current.version + 1,
      status: 'paused',
    });
    assert.equal(paused.status, 201, await paused.clone().text());
    const { version } = (await paused.json()) as { version: number };
    const full = await edit(version, { externalMedia: { videoUrl: null } });
    assert.equal(full.status, 409);
    assert.deepEqual(await full.json(), limitError);
    await pool.query(
      'DELETE FROM listing_form_drafts WHERE owner_id=$1 AND listing_id IS NULL',
      [me.id],
    );
    const changed = await edit(version, { externalMedia: { videoUrl: null } });
    assert.equal(changed.status, 200);
    const latest = (await changed.json()) as {
      version: number;
      externalMedia: unknown;
    };
    assert.deepEqual(latest.externalMedia, {
      virtualTourUrl: gallery.virtualTourUrl,
    });
    assert.equal((await asPublic()).status, 404);
    const caseId = randomUUID();
    await pool.query("UPDATE listings SET status='moderation' WHERE id=$1", [
      publishedDraft.id,
    ]);
    await pool.query(
      'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,$3)',
      [caseId, publishedDraft.id, latest.version],
    );
    const administration = app.get(Administration);
    const materials = await administration.materials(caseId);
    assert.deepEqual(materials.listing.externalMedia, latest.externalMedia);
    assert.equal((await asPublic()).status, 404);
    await pool.query('UPDATE listings SET version=version+1 WHERE id=$1', [
      publishedDraft.id,
    ]);
    await assert.rejects(administration.materials(caseId), { status: 404 });
  } finally {
    await app.close();
    await pool.end();
  }
});
