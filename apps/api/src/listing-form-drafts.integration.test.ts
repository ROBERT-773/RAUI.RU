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
import {
  listingCategories,
  listingModes,
  isListingScenario,
  commercialListingTypes,
} from '@raui/types/product';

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
      terms: { contactName: 'private' },
      externalMedia: {
        videoUrl: 'https://',
        virtualTourUrl: 'https://tour.example.com/draft',
      },
    };
    // Every case has a private seller in the temporary database. The separate
    // ownership and deletion tests below exercise those endpoints once.
    await context.test(
      'each supported property and deal restores both versions of its private form',
      async (checks) => {
        let count = 0;
        for (const category of listingCategories) {
          const types =
            category === 'commercial'
              ? commercialListingTypes
              : category === 'parking'
                ? ['garage', 'box', 'parking_space']
                : [''];
          for (const subtype of types) {
            for (const deal of listingModes) {
              if (!isListingScenario(deal, category)) continue;
              const key = 'F' + String(++count).padStart(2, '0');
              await checks.test(
                [key, category, subtype, deal].filter(Boolean).join(' '),
                async () => {
                  const seller = await account(
                    '+7999922' + String(count).padStart(4, '0'),
                  );
                  const url = route + '/' + randomUUID();
                  const attributes: Record<string, string> = { area: '52.5' };
                  if (category === 'commercial')
                    attributes.commercial_property_type = subtype;
                  if (category === 'parking')
                    attributes.parking_unit_type = subtype;
                  if (
                    [
                      'apartment',
                      'secondary',
                      'new_build',
                      'aparthotel',
                      'house',
                      'townhouse',
                    ].includes(category)
                  )
                    attributes.rooms = '7';
                  if (
                    [
                      'apartment',
                      'secondary',
                      'new_build',
                      'aparthotel',
                      'room',
                    ].includes(category)
                  ) {
                    attributes.floor = '5';
                    attributes.floors = '12';
                  }
                  const next = {
                    ...form,
                    step: 3,
                    category,
                    deal,
                    attributes,
                    title: 'Объект ' + key,
                    terms: {},
                    price:
                      deal === 'sale'
                        ? '12250000'
                        : deal === 'long_rent'
                          ? '56000'
                          : '4800',
                  };
                  const saved = await request(url, seller, 'PUT', {
                    version: 0,
                    form: next,
                  });
                  assert.equal(saved.status, 200, await saved.clone().text());
                  const read = async (version: number, body: typeof next) => {
                    const restored = await request(url, seller);
                    assert.equal(restored.status, 200);
                    const result = (await restored.json()) as {
                      version: number;
                      form: unknown;
                    };
                    assert.equal(result.version, version);
                    assert.deepEqual(result.form, body);
                  };
                  await read(1, next);
                  const edited = {
                    ...next,
                    attributes: { ...attributes, area: '63.75' },
                    price: String(Number(next.price) + 200),
                  };
                  const update = await request(url, seller, 'PUT', {
                    version: 1,
                    form: edited,
                  });
                  assert.equal(update.status, 200, await update.clone().text());
                  await read(2, edited);
                },
              );
            }
          }
        }
        assert.equal(count, 51);
      },
    );
    await context.test(
      'agent apartment terms survive private draft, listing creation and a later change of utility arrangement',
      async () => {
        const agent = await account('+79999061108');
        const draftId = randomUUID();
        const terms = {
          commission: 35,
          commissionPayer: 'tenant',
          commissionMode: 'percent',
          rentalPartnerBonusPercent: 12.5,
          vacantFrom: '2028-02-29',
          prepayment: '4 месяца и более',
          utilitiesIncluded: false,
          utilitiesFullBill: true,
        };
        const draftPath = route + '/' + draftId;
        const invalidDate = await request(draftPath, agent, 'PUT', {
          version: 0,
          form: {
            ...form,
            deal: 'long_rent',
            terms: { vacantFrom: '2027-02-29' },
          },
        });
        assert.equal(invalidDate.status, 400);
        const response = await request(draftPath, agent, 'PUT', {
          version: 0,
          form: { ...form, deal: 'long_rent', terms },
        });
        assert.equal(response.status, 200, await response.clone().text());
        const restored = await request(draftPath, agent);
        assert.equal(restored.status, 200);
        const saved = (await restored.json()) as {
          version: number;
          form: { terms: object };
        };
        assert.deepEqual(saved.form.terms, terms);
        const address = {
          formatted: 'Москва Тверская 17',
          locality: 'Москва',
          longitude: 37.6,
          latitude: 55.7,
        };
        const created = await request('/v1/listings', agent, 'POST', {
          property: {
            category: 'apartment',
            attributes: { area: 55, kitchen_area: 10 },
            address,
          },
          formDraft: { id: draftId, version: saved.version },
          dealType: 'long_rent',
          title: 'Квартира',
          description: 'Светлая квартира с кухней.',
          price: 35000,
          terms: saved.form.terms,
        });
        assert.equal(created.status, 201, await created.clone().text());
        const listing = (await created.json()) as {
          id: string;
          version: number;
          terms: object;
        };
        assert.deepEqual(listing.terms, terms);
        const changed = {
          commission: 35,
          commissionPayer: 'tenant',
          commissionMode: 'percent',
          rentalPartnerBonusPercent: 8.25,
          vacantFrom: '2028-03-01',
          prepayment: '3 месяца',
          utilitiesByMeter: true,
        };
        const edited = await request(
          '/v1/listings/' + listing.id,
          agent,
          'PATCH',
          { version: listing.version, terms: changed },
        );
        assert.equal(edited.status, 200, await edited.clone().text());
        const result = await pool.query(
          'SELECT terms FROM listings WHERE id=$1',
          [listing.id],
        );
        assert.deepEqual(result.rows[0]!.terms, changed);
        // The isolated test database models a reviewed listing here, as below.
        await pool.query(
          "UPDATE listings SET status='published',published_at=now(),version=version+1 WHERE id=$1",
          [listing.id],
        );
        const publicResponse = await fetch(
          origin + '/v1/listings/' + listing.id + '/public',
        );
        assert.equal(
          publicResponse.status,
          200,
          await publicResponse.clone().text(),
        );
        const detail = (await publicResponse.json()) as { rentalTerms: object };
        assert.deepEqual(detail.rentalTerms, {
          commission: 35,
          commissionPayer: 'tenant',
          prepayment: '3 месяца',
          vacantFrom: '2028-03-01',
          utilitiesByMeter: true,
        });
        assert.doesNotMatch(
          JSON.stringify(detail),
          /rentalPartnerBonusPercent|partnerCommission/,
        );
      },
    );
    const limitError = { code: 'LISTING_DRAFT_LIMIT_EXCEEDED', limit: 10 };
    await context.test(
      'manual publication revalidates the deal, dependent attributes and partial terms on the server',
      async () => {
        const owner = await account('+79999061107');
        const createProperty = async (
          category: string,
          attributes: Record<string, unknown>,
        ) => {
          const response = await request('/v1/properties', owner, 'POST', {
            category,
            attributes,
            address: {
              formatted: 'Москва Тверская 17',
              locality: 'Москва',
              longitude: 37.6,
              latitude: 55.7,
            },
          });
          assert.equal(response.status, 201, await response.clone().text());
          return ((await response.json()) as { id: string }).id;
        };
        const submit = (body: object) =>
          request('/v1/listings', owner, 'POST', {
            title: 'Объект на Тверской',
            description: 'Светлое помещение с отдельным входом.',
            price: 150000,
            ...body,
          });
        const commercial = await createProperty('commercial', {
          area: 80,
          commercial_property_type: 'Стрит-ритейл',
          commercial_building_use: 'street_retail',
          commercial_showcase: true,
          commercial_building_class: 'C+',
        });
        assert.equal(
          (await submit({ propertyId: commercial, dealType: 'short_rent' }))
            .status,
          400,
        );
        assert.equal(
          (
            await submit({
              propertyId: commercial,
              dealType: 'long_rent',
              terms: { petsPolicy: 'Да' },
            })
          ).status,
          400,
        );
        const monthly = await submit({
          propertyId: commercial,
          dealType: 'long_rent',
          terms: {
            commercialLeaseType: 'direct',
            commercialVat: 'exempt',
            commercialExpenses: 'separate',
            commercialExpenseAmount: 5000,
            commercialRatePerMetre: 1875,
          },
        });
        assert.equal(monthly.status, 201, await monthly.clone().text());
        const item = (await monthly.json()) as { id: string; version: number };
        const patch = await request('/v1/listings/' + item.id, owner, 'PATCH', {
          version: item.version,
          terms: {
            commercialExpenses: 'included',
            commercialExpenseAmount: 5000,
          },
        });
        assert.equal(patch.status, 400);
        const flat = await createProperty('apartment', {
          area: 55,
          kitchen_area: 10,
        });
        const daily = { propertyId: flat, dealType: 'short_rent' };
        const times = { checkInTime: '18:30', checkOutTime: '10:15' };
        for (const invalid of [
          { ...daily, terms: { checkInTime: '24:00' } },
          { ...daily, dealType: 'sale', terms: times },
          { propertyId: commercial, dealType: 'long_rent', terms: times },
        ])
          assert.equal((await submit(invalid)).status, 400);
        const timed = await submit({ ...daily, terms: times });
        assert.equal(timed.status, 201, await timed.clone().text());
        const saved = (await timed.json()) as {
          id: string;
          version: number;
          terms: object;
        };
        assert.deepEqual(saved.terms, times);
        const clear = await request(
          '/v1/listings/' + saved.id,
          owner,
          'PATCH',
          {
            version: saved.version,
            terms: { checkOutTime: '00:00' },
          },
        );
        assert.equal(clear.status, 200, await clear.clone().text());
        assert.deepEqual(((await clear.json()) as { terms: object }).terms, {
          checkOutTime: '00:00',
        });
        assert.equal(
          (
            await submit({
              ...daily,
              terms: {
                availableFrom: '2028-02-28',
                availableUntil: '2028-03-01',
                minimumNights: 3,
              },
            })
          ).status,
          400,
        );
        const checkGate = async (
          body: object,
          expected: string,
          previousPolicy = false,
        ) => {
          const created = await submit(body);
          assert.equal(created.status, 201, await created.clone().text());
          const draft = (await created.json()) as {
            id: string;
            version: number;
          };
          const transition = (version: number, status: string) =>
            request(
              '/v1/listings/' + draft.id + '/transitions',
              owner,
              'POST',
              { version, status },
            );
          if (previousPolicy)
            await pool.query(
              `UPDATE listing_sources s SET metadata = s.metadata - 'requiresRentalUtilities' FROM listings l WHERE l.id=$1 AND s.id=l.source_id`,
              [draft.id],
            );
          const step = await transition(draft.version, 'processing');
          assert.equal(step.status, 201, await step.clone().text());
          const denied = await transition(
            ((await step.json()) as { version: number }).version,
            'moderation',
          );
          assert.equal(denied.status, 400);
          const result = (await denied.json()) as {
            fields: { path: string }[];
          };
          assert.ok(
            result.fields?.some((field) => field.path === expected),
            JSON.stringify(result),
          );
          const cases = await pool.query(
            'SELECT id FROM moderation_cases WHERE listing_id=$1',
            [draft.id],
          );
          assert.equal(cases.rowCount, 0);
        };
        await checkGate(
          { propertyId: commercial, dealType: 'long_rent' },
          'terms.commercialLeaseType',
        );
        await checkGate(daily, 'terms.guestCapacity');
        const monthlyHome = { propertyId: flat, dealType: 'long_rent' };
        await checkGate(monthlyHome, 'terms.utilitiesIncluded');
        await checkGate(
          {
            ...monthlyHome,
            terms: {
              commissionPayer: 'owner',
              commission: 50,
              utilitiesIncluded: false,
            },
          },
          'attributes.floor',
        );
        await checkGate(
          { ...monthlyHome, terms: { commission: 50 } },
          'attributes.floor',
          true,
        );
        await checkGate(
          { propertyId: flat, dealType: 'sale' },
          'terms.saleType',
        );
        await checkGate(
          { propertyId: flat, dealType: 'sale', terms: { saleType: 'direct' } },
          'attributes.floor',
        );
      },
    );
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
        attributes:
          i === 46
            ? { ...form.attributes, additional_metro: 'Водники' }
            : form.attributes,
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
    for (const q of [
      'тверская',
      'МОСКВА',
      'парк',
      'водники',
      target.toUpperCase(),
    ]) {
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
      formDraft: { id: completed, version: 1 },
    });
    assert.equal(linked.status, 201, await linked.clone().text());
    const publishedDraft = (await linked.json()) as {
      id: string;
      version: number;
      externalMedia: unknown;
    };
    assert.deepEqual(publishedDraft.externalMedia, gallery);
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
    assert.deepEqual(current.terms, { negotiable: false });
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
