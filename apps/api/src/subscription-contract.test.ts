import { enrichOpenApi } from './common/openapi';
import type { OpenAPIObject } from '@nestjs/swagger';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listingSubscriptionSchema,
  listingSubscriptionDeliverySchema,
  listingSubscriptionDisableSchema,
} from './modules/product/subscription-contract';
import {
  savedSearchSubscriptionInput,
  savedSearchDeliveryPayload,
  lockSavedSearchEmail,
  savedSearchEmailContent,
} from './modules/product/saved-search-delivery';
import {
  completedPublications,
  SavedSearchEmail,
} from './modules/product/saved-search-email';
import type { Database, Sql } from './modules/database/database';
import type { Search } from './modules/search/search';

const preference = {
  events: ['price_drop'],
  channels: ['email'],
  frequency: 'daily',
  consent: true,
};

test('saved search email requires explicit opt-in and a current owned version', () => {
  assert.equal(
    savedSearchSubscriptionInput.safeParse({ enabled: true, version: 1 })
      .success,
    true,
  );
  assert.equal(
    savedSearchSubscriptionInput.safeParse({ enabled: false, version: 1 })
      .success,
    true,
  );
  for (const input of [
    {},
    { enabled: true },
    { enabled: true, version: 0 },
    { enabled: 'true', version: 1 },
    { enabled: true, version: 1, userId: 'other' },
  ])
    assert.equal(savedSearchSubscriptionInput.safeParse(input).success, false);
});

test('saved search email payload contains only a generation and unique public listing IDs', () => {
  const searchId = 'c5a49138-8e1c-4aae-96d8-a72356a62b21';
  const id = 'cd3c9f49-b505-4583-901a-fdb224e383fb';
  const listing = { id, version: 3 };
  const payload = { searchId, generation: 1, listings: [listing] };
  assert.deepEqual(savedSearchDeliveryPayload.parse(payload), payload);
  for (const invalid of [
    { ...payload, generation: 0 },
    { ...payload, listings: [listing, { ...listing, version: 4 }] },
    { ...payload, listings: [] },
    { ...payload, destination: 'other@example.org' },
  ])
    assert.equal(savedSearchDeliveryPayload.safeParse(invalid).success, false);
});

const savedSearchId = 'c5a49138-8e1c-4aae-96d8-a72356a62b21';
const newListingId = 'cd3c9f49-b505-4583-901a-fdb224e383fb';
const removedListingId = 'cd3c9f49-b505-4583-901a-fdb224e383fc';
const newPhotoId = '7fa64b60-09bb-487d-a096-831c91f497c0';
const optInAt = '2026-12-01T10:00:00.000001Z';
const later = '2026-12-01T10:03:00.000001Z';

test('scan cursor waits for unindexed listings while allowing a stale index entry to expire', () => {
  const first = {
    listing_id: newListingId,
    listing_version: 2,
    position: '17',
    expired_wait: false,
  };
  const second = { ...first, listing_id: removedListingId };
  assert.deepEqual(completedPublications([first, second], [removedListingId]), [
    first,
  ]);
  assert.deepEqual(
    completedPublications(
      [first, { ...second, expired_wait: true }],
      [removedListingId],
    ),
    [first, { ...second, expired_wait: true }],
  );
});

test('outbox rechecks consent and publication date before building a link and photo for the current listing', async () => {
  const calls: { statement: string; args: unknown[] }[] = [];
  let current = false;
  const connection = {} as Sql;
  const db = {
    rows: async (statement: string, args: unknown[], sql: Sql) => {
      assert.equal(sql, connection);
      calls.push({ statement, args });
      return statement.includes('FROM saved_searches')
        ? current
          ? [
              {
                name: 'Станция',
                definition: { q: 'Метро & парк' },
                subscription_since: optInAt,
              },
            ]
          : []
        : [
            {
              id: newListingId,
              title: 'Новый объект',
              photo_id: newPhotoId,
            },
          ];
    },
  } as unknown as Database;
  const payload = {
    searchId: savedSearchId,
    generation: 3,
    listings: [
      { id: newListingId, version: 2 },
      { id: removedListingId, version: 4 },
    ],
  };
  assert.equal(
    await lockSavedSearchEmail(db, connection, 'subscriber', payload),
    null,
  );
  assert.equal(calls.length, 1);
  assert.match(
    calls[0]!.statement,
    /user_id=\$2[\s\S]*subscription_generation=\$3 AND subscription_enabled FOR UPDATE/,
  );
  assert.deepEqual(calls[0]!.args, [savedSearchId, 'subscriber', 3]);
  current = true;
  const consent = await lockSavedSearchEmail(
    db,
    connection,
    'subscriber',
    payload,
  );
  assert.ok(consent);
  const content = await savedSearchEmailContent(db, connection, consent);
  assert.ok(content);
  assert.deepEqual(content.items, [
    {
      label: 'Новый объект',
      path: `/listings/${newListingId}`,
      imagePath: `/api/v1/media/${newPhotoId}/small`,
      actionLabel: 'Посмотреть подробнее',
    },
  ]);
  assert.equal(Object.hasOwn(content, 'action'), false);
  assert.deepEqual(content.secondary, {
    label: 'Управлять подпиской',
    path: '/account?tab=saved',
  });
  assert.match(
    calls.at(-1)!.statement,
    /FROM public_search_listings[\s\S]*wanted.version=l.version[\s\S]*p\.published_at>\$3/,
  );
  assert.deepEqual(calls.at(-1)!.args, [
    [newListingId, removedListingId],
    [2, 4],
    optInAt,
  ]);
});

test('scan uses a stable dedupe key and commits no outbox row if opt-out changed the claim', async () => {
  const mutations: { statement: string; args: unknown[] }[] = [];
  let current = true;
  const work = {
    id: savedSearchId,
    user_id: 'subscriber',
    definition: {},
    subscription_generation: 4,
    since: optInAt,
    cursor: '0',
    lease: later,
  };
  const db = {
    rows: async (sql: string, args?: unknown[]) => {
      if (sql.includes('FOR UPDATE OF s SKIP LOCKED')) return [work];
      if (sql.includes('pg_try_advisory_xact_lock')) return [];
      assert.deepEqual(args, [optInAt, '0', 50]);
      return [
        {
          listing_id: newListingId,
          listing_version: 2,
          position: '17',
          expired_wait: false,
        },
      ];
    },
    transaction: async (run: (sql: Sql) => Promise<unknown>) =>
      run({
        query: async (statement: string, args: unknown[]) => {
          mutations.push({ statement, args });
          return { rowCount: current ? 1 : 0 };
        },
      } as Sql),
  } as unknown as Database;
  const search = {
    savedSearchMatches: async () => ({ matched: [newListingId], waiting: [] }),
  } as unknown as Search;
  const scanner = new SavedSearchEmail(db, search);
  assert.equal(await scanner.once(), true);
  assert.equal(mutations.length, 2);
  assert.match(
    mutations[0]!.statement,
    /subscription_enabled AND subscription_generation=\$2 AND subscription_due_at=\$3/,
  );
  assert.match(
    mutations[1]!.statement,
    /ON CONFLICT\(user_id,channel,dedupe_key\) DO NOTHING/,
  );
  assert.equal(mutations[1]!.args[2], `saved-search:${savedSearchId}:4:17`);
  current = false;
  assert.equal(await scanner.once(), true);
  assert.equal(mutations.length, 3);
  assert.match(mutations[2]!.statement, /^UPDATE saved_searches/);
});

test('saved-search emails send up to five matches and resume at the next publication', async () => {
  const candidates = Array.from({ length: 60 }, (_, index) => ({
    listing_id: `cd3c9f49-b505-4583-901a-${String(index).padStart(12, '0')}`,
    listing_version: 2,
    position: String(index + 1),
    expired_wait: false,
  }));
  const matchIds = [2, 4, 7, 9, 10, 18].map(
    (position) => candidates[position - 1]!.listing_id,
  );
  const emails: { key: unknown; ids: string[] }[] = [];
  const quickScans: unknown[] = [];
  let cursor = '0';
  const db = {
    rows: async (sql: string, args?: unknown[]) => {
      if (sql.includes('FOR UPDATE OF s SKIP LOCKED'))
        return [
          {
            id: savedSearchId,
            user_id: 'subscriber',
            definition: {},
            subscription_generation: 4,
            since: optInAt,
            cursor,
            lease: later,
          },
        ];
      if (sql.includes('pg_try_advisory_xact_lock')) return [];
      assert.deepEqual(args, [optInAt, cursor, 50]);
      return candidates.slice(Number(cursor), Number(cursor) + 50);
    },
    transaction: async (run: (sql: Sql) => Promise<unknown>) =>
      run({
        query: async (statement: string, args: unknown[]) => {
          if (statement.startsWith('UPDATE saved_searches')) {
            cursor = String(args[3] ?? cursor);
            quickScans.push(args[4]);
          } else {
            const payload = savedSearchDeliveryPayload.parse(
              JSON.parse(String(args[3])),
            );
            emails.push({
              key: args[2],
              ids: payload.listings.map(({ id }) => id),
            });
          }
          return { rowCount: 1 };
        },
      } as Sql),
  } as unknown as Database;
  const search = {
    savedSearchMatches: async (_input: unknown, ids: string[]) => ({
      matched: ids.filter((id) => matchIds.includes(id)),
      waiting: [],
    }),
  } as unknown as Search;
  const scanner = new SavedSearchEmail(db, search);
  await scanner.once();
  assert.equal(cursor, '10');
  await scanner.once();
  assert.equal(cursor, '60');
  await scanner.once();
  assert.deepEqual(quickScans, [false, true, false]);
  assert.deepEqual(emails, [
    { key: `saved-search:${savedSearchId}:4:10`, ids: matchIds.slice(0, 5) },
    { key: `saved-search:${savedSearchId}:4:60`, ids: matchIds.slice(5) },
  ]);
});

test('listing subscription requires explicit consent, events, channel and frequency', () => {
  assert.equal(listingSubscriptionSchema.safeParse(preference).success, true);
  for (const field of Object.keys(preference)) {
    const input: Record<string, unknown> = { ...preference };
    delete input[field];
    assert.equal(listingSubscriptionSchema.safeParse(input).success, false);
  }
  for (const override of [
    { consent: false },
    { events: [] },
    { channels: [] },
    { events: ['price_drop', 'price_drop'] },
    { channels: ['email', 'email'] },
    { channels: ['sms'] },
    { events: ['marketing'] },
    { userId: 'another-account' },
    { frequency: 'weekly' },
    { version: -1 },
    { version: 1.2 },
  ])
    assert.equal(
      listingSubscriptionSchema.safeParse({ ...preference, ...override })
        .success,
      false,
    );
});
test('subscription disable requires positive version and rejects ownership overrides', () => {
  assert.equal(
    listingSubscriptionDisableSchema.safeParse({ version: 1 }).success,
    true,
  );
  for (const input of [
    {},
    { version: 0 },
    { version: 1.5 },
    { version: 1, userId: 'other' },
  ])
    assert.equal(
      listingSubscriptionDisableSchema.safeParse(input).success,
      false,
    );
});

test('OpenAPI exposes explicit subscription consent and version-protected disable', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: {
      '/v1/account/listing-subscriptions/{id}': {
        get: { responses: {} },
        post: { responses: {} },
      },
      '/v1/account/listing-subscriptions/{id}/disable': {
        post: { responses: {} },
      },
    },
  };
  enrichOpenApi(document);
  const subscribe =
    document.paths['/v1/account/listing-subscriptions/{id}']!.post!;
  const disable =
    document.paths['/v1/account/listing-subscriptions/{id}/disable']!.post!;
  const body = JSON.stringify(subscribe.requestBody);
  assert.match(body, /version/);
  assert.ok(subscribe.responses['409']);
  assert.match(
    JSON.stringify(
      document.paths['/v1/account/listing-subscriptions/{id}']!.get!.responses[
        '200'
      ],
    ),
    /enabled/,
  );
  assert.match(body, /consent/);
  assert.match(body, /price_drop/);
  assert.match(body, /frequency/);
  assert.ok(subscribe.security?.length);
  assert.ok(disable.responses['409']);
  assert.match(JSON.stringify(disable.requestBody), /version/);
  assert.match(
    JSON.stringify(disable.responses['201']),
    /no new transport attempts for the previous subscription/,
  );
  assert.match(
    JSON.stringify(disable.responses['201']),
    /already accepted by the provider cannot be recalled/,
  );
});

test('internal delivery envelope requires strict current-state provenance and safe exact event values', () => {
  const base = {
    listingId: '12345678-1234-4234-8234-123456789abc',
    listingVersion: 8,
    subscriptionVersion: 1,
    event: {
      kind: 'price_drop',
      previousPriceMinor: Number.MAX_SAFE_INTEGER,
      priceMinor: Number.MAX_SAFE_INTEGER - 1,
    },
  };
  assert.equal(listingSubscriptionDeliverySchema.safeParse(base).success, true);
  for (const listingVersion of [
    undefined,
    null,
    0,
    -1,
    1.5,
    '8',
    Number.MAX_SAFE_INTEGER + 1,
  ])
    assert.equal(
      listingSubscriptionDeliverySchema.safeParse({ ...base, listingVersion })
        .success,
      false,
    );
  for (const event of [
    { ...base.event, priceMinor: 0 },
    { ...base.event, priceMinor: 1.001 },
    { ...base.event, priceMinor: '1e2' },
    { ...base.event, previousPriceMinor: Number.MAX_SAFE_INTEGER + 1 },
    { ...base.event, priceMinor: Number.MAX_SAFE_INTEGER },
    { ...base.event, privateReason: 'hidden' },
    { kind: 'availability', available: 'false' },
    { kind: 'availability', available: false, title: 'hidden' },
  ])
    assert.equal(
      listingSubscriptionDeliverySchema.safeParse({ ...base, event }).success,
      false,
    );
  assert.equal(
    listingSubscriptionDeliverySchema.safeParse({ ...base, title: 'hidden' })
      .success,
    false,
  );
  assert.equal(
    listingSubscriptionDeliverySchema.safeParse({
      ...base,
      event: { kind: 'availability', available: false },
    }).success,
    true,
  );
});
