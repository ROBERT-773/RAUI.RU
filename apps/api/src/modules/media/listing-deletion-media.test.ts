import { deepEqual, equal, match, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import type { Actor } from '../../common/security';
import type { Database, Sql } from '../database/database';
import { FeedPhotos } from '../professional/feed-photos';
import type { FeedPhotoFetcher } from '../professional/feed-photos-fetch';
import type { ObjectStorage } from './storage';
import { Media } from './media';
import type { PhotoCleanupClaim } from './photo-cleanup';
import {
  retireDeletedListingMedia,
  scheduleListingMediaRetirement,
} from './listing-deletion-media';

const listingId = '12345678-1000-4000-8000-012345678900';
const manualId = '12345678-1000-4000-8000-012345678901';
const feedId = '12345678-1000-4000-8000-012345678902';
const lease = '2026-12-15 19:28:00.123456+00';

function fakeSql(results: unknown[][]) {
  const calls: { statement: string; arguments: unknown[] }[] = [];
  const sql = {
    async query(statement: string, args: unknown[] = []) {
      calls.push({ statement, arguments: args });
      return { rows: results.shift() ?? [] };
    },
  } as unknown as Sql;
  return { sql, calls };
}

test('only an explicit scheduled deletion can retire media', async () => {
  const { sql, calls } = fakeSql([[], []]);
  await scheduleListingMediaRetirement(sql, listingId);
  match(calls[0]!.statement, /INSERT INTO listing_media_retirements/);
  match(calls[0]!.statement, /ON CONFLICT DO NOTHING/);
  deepEqual(calls[0]!.arguments, [listingId]);

  await retireDeletedListingMedia(sql);
  equal(calls.length, 2);
  match(calls[1]!.statement, /l\.deleted_at IS NOT NULL/);
  match(calls[1]!.statement, /FOR UPDATE OF l,r SKIP LOCKED/);
});

test('a concurrent claim keeps its media and its durable retirement request', async () => {
  const { sql, calls } = fakeSql([
    [{ listing_id: listingId }],
    [{ leased: true }],
  ]);
  await retireDeletedListingMedia(sql);
  equal(calls.length, 2);
  match(calls[1]!.statement, /FOR UPDATE OF j/);
  deepEqual(calls[1]!.arguments, [listingId]);
});

test("queues all managed renditions before retiring only this listing's rows", async () => {
  const { sql, calls } = fakeSql([
    [{ listing_id: listingId }],
    [{ leased: false }],
    [
      {
        id: manualId,
        original_key: `originals/${manualId}.webp`,
        variants: {
          thumb: { key: `processed/${manualId}/thumb.webp` },
          small: { key: `processed/${feedId}/small.webp` },
          old: `processed/${manualId}/legacy.webp`,
          invalid: null,
        },
        feed_photo_position: null,
      },
      {
        id: feedId,
        original_key: `originals/${feedId}.webp`,
        variants: { old: `processed/${feedId}/legacy.webp` },
        feed_photo_position: 0,
      },
    ],
  ]);
  await retireDeletedListingMedia(sql);
  equal(calls.length, 8);
  match(calls[3]!.statement, /INSERT INTO professional_photo_cleanup/);
  match(calls[3]!.statement, /interval '15 minutes'/);
  const [id, keys] = calls[3]!.arguments as [string, string[]];
  equal(id, manualId);
  equal(keys.length, 18);
  ok(keys.includes(`originals/${manualId}.webp`));
  ok(keys.includes(`processed/${manualId}/legacy.webp`));
  ok(keys.includes(`processed/${manualId}/reclassified/small.webp`));
  ok(!keys.some((key) => key.includes(feedId)));
  match(calls[4]!.statement, /DELETE FROM media_jobs/);
  match(calls[5]!.statement, /DELETE FROM media WHERE/);
  deepEqual(calls[4]!.arguments, [[manualId, feedId]]);
  deepEqual(calls[5]!.arguments, [[manualId, feedId]]);
  match(calls[6]!.statement, /UPDATE professional_photo_cleanup/);
  equal(calls[6]!.arguments[0], feedId);
  ok(
    (calls[6]!.arguments[1] as string[]).includes(
      `processed/${feedId}/legacy.webp`,
    ),
  );
  match(calls[7]!.statement, /DELETE FROM listing_media_retirements/);
  deepEqual(calls[7]!.arguments, [listingId]);
});

test('object cleanup defers keys still referenced by any media row', async () => {
  const unused = `processed/${manualId}/thumb.webp`;
  const shared = `processed/${manualId}/small.webp`;
  const { sql, calls } = fakeSql([
    [{ media_id: manualId, object_keys: [unused, shared], lease }],
    [{ key: unused }],
  ]);
  const deleted: string[] = [];
  const cleaner = new FeedPhotos(
    { pool: sql } as unknown as Database,
    {
      async delete(key: string) {
        deleted.push(key);
      },
    } as ObjectStorage,
    {} as FeedPhotoFetcher,
  );
  await cleaner.cleanup();
  deepEqual(deleted, [unused]);
  match(calls[1]!.statement, /m\.original_key=candidate\.key/);
  match(calls[1]!.statement, /variant\.value->>'key'=candidate\.key/);
  match(calls[1]!.statement, /variant\.value #>> '\{\}' = candidate\.key/);
  match(calls[2]!.statement, /interval '1 day'/);
  deepEqual(calls[2]!.arguments, [manualId, [shared], lease]);
  match(calls[2]!.statement, /available_at=\$3::timestamptz/);
});

const seller: Actor = {
  id: listingId,
  role: 'owner',
  session_id: listingId,
  email_verified_at: 'now',
  phone_verified_at: 'now',
};
const original = `originals/${manualId}.webp`;
const preview = `processed/${manualId}/raui-v1/small.webp`;

function deletionFixture(
  options: {
    state?: 'ready' | 'failed';
    attempts?: number;
    feed?: boolean;
    rollback?: boolean;
    failDelete?: boolean;
    shared?: boolean;
    takeover?: boolean;
  } = {},
) {
  const events: string[] = [];
  const removed: string[] = [];
  const reservations: PhotoCleanupClaim[] = [];
  const asset = {
    id: manualId,
    listing_id: listingId,
    state: options.state ?? 'ready',
    feed_photo_position: options.feed ? 0 : null,
    original_key: original,
    variants:
      options.state === 'failed'
        ? {}
        : {
            small: { key: preview },
            large: { key: preview },
            foreign: { key: `processed/${feedId}/small.webp` },
          },
  };
  const sql = {
    async query(statement: string, args: unknown[]) {
      if (statement.startsWith('DELETE FROM media_jobs'))
        return { rows: [{ attempts: options.attempts ?? 1 }] };
      if (statement.startsWith('UPDATE listings')) return { rows: [] };
      match(statement, /INSERT INTO professional_photo_cleanup/);
      match(statement, /true,clock_timestamp\(\)\+interval '15 minutes'/);
      match(statement, /available_at::text AS lease/);
      deepEqual(args[0], manualId);
      const row = {
        media_id: manualId,
        object_keys: args[1] as string[],
        lease,
      };
      reservations.push(row);
      events.push('reserve');
      return { rows: [row] };
    },
  };
  const poolCalls: { statement: string; args: unknown[] }[] = [];
  const db = {
    async rows(statement: string) {
      if (statement.startsWith('SELECT listing_id')) return [asset];
      match(statement, /DELETE FROM media WHERE id=/);
      events.push('remove');
      return [asset];
    },
    async transaction(operation: (client: typeof sql) => Promise<unknown>) {
      const result = await operation(sql);
      if (options.rollback) throw new Error('transaction rolled back');
      events.push('commit');
      return result;
    },
    pool: {
      async query(statement: string, args: unknown[]) {
        poolCalls.push({ statement, args });
        if (statement.startsWith('SELECT candidate.key')) {
          events.push('check');
          const keys = options.takeover ? [] : (args[0] as string[]);
          return {
            rows: keys
              .filter((key) => !options.shared || key !== preview)
              .map((key) => ({ key })),
          };
        }
        return { rowCount: options.takeover ? 0 : 1 };
      },
    },
  };
  const service = new Media(
    db as unknown as Database,
    {
      get: async () => ({ id: listingId, status: 'draft', version: 1 }),
    } as never,
    {
      async delete(key: string) {
        removed.push(key);
        if (options.failDelete && key === preview)
          throw new Error('storage offline');
      },
    } as ObjectStorage,
    {} as never,
    { history: async () => {} } as never,
    {} as never,
  );
  return {
    run: () => service.removeImage(seller, manualId),
    events,
    removed,
    reservations,
    poolCalls,
  };
}

test('a ready photo reserves only recorded files, deduplicates them and clears the claim after commit', async () => {
  const f = deletionFixture();
  deepEqual(await f.run(), { ok: true });
  deepEqual(f.events, ['remove', 'reserve', 'commit', 'check']);
  deepEqual(f.reservations[0]!.object_keys, [original, preview]);
  deepEqual(f.removed, [original, preview]);
  match(f.poolCalls[0]!.statement, /available_at=\$3::timestamptz/);
  deepEqual(f.poolCalls[0]!.args, [[original, preview], manualId, lease]);
  match(f.poolCalls[1]!.statement, /DELETE FROM professional_photo_cleanup/);
  match(f.poolCalls[1]!.statement, /available_at=\$2::timestamptz/);
  deepEqual(f.poolCalls[1]!.args, [manualId, lease]);
});

test('failed and retried images also retire unpublished intermediate renditions', async () => {
  for (const options of [{ state: 'failed' as const }, { attempts: 2 }]) {
    const f = deletionFixture(options);
    await f.run();
    ok(f.removed.includes(original));
    ok(f.removed.includes(preview));
    ok(f.removed.includes(`processed/${manualId}/avif.avif`));
    ok(f.removed.includes(`processed/${manualId}/reclassified/large.webp`));
    deepEqual(f.removed, f.reservations[0]!.object_keys);
  }
});

test('a failed storage delete leaves the committed cleanup claim for retry', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const f = deletionFixture({ failDelete: true });
  deepEqual(await f.run(), { ok: true });
  deepEqual(f.removed, [original, preview]);
  equal(f.poolCalls.length, 1);
  equal(log.mock.callCount(), 1);
  const retry = {
    ...f.reservations[0]!,
    lease: '2026-12-15 19:43:01.123456+00',
  };
  const { sql, calls } = fakeSql([
    [retry],
    [{ key: original }, { key: preview }],
  ]);
  const retried: string[] = [];
  const worker = new FeedPhotos(
    { pool: sql } as unknown as Database,
    {
      async delete(key: string) {
        retried.push(key);
      },
    } as ObjectStorage,
    {} as FeedPhotoFetcher,
  );
  await worker.cleanup();
  deepEqual(retried, [original, preview]);
  deepEqual(calls[2]!.arguments, [manualId, retry.lease]);
});

test('no file is deleted on rollback, by a stale claim, or instead of the feed trigger', async () => {
  const cancelled = deletionFixture({ rollback: true });
  await rejects(cancelled.run(), /rolled back/);
  deepEqual(cancelled.removed, []);
  const feed = deletionFixture({ feed: true });
  await feed.run();
  deepEqual(feed.reservations, []);
  deepEqual(feed.removed, []);
  const stale = deletionFixture({ takeover: true });
  await stale.run();
  deepEqual(stale.removed, []);
  match(stale.poolCalls[1]!.statement, /available_at=\$3::timestamptz/);
});

test('a shared preview stays in the queue when its original is unowned', async () => {
  const f = deletionFixture({ shared: true });
  await f.run();
  deepEqual(f.removed, [original]);
  deepEqual(f.poolCalls[1]!.args, [manualId, [preview], lease]);
  match(f.poolCalls[1]!.statement, /interval '1 day'/);
});
