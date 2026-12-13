import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import type { Database, Sql } from '../database/database';
import { FeedPhotos } from '../professional/feed-photos';
import type { FeedPhotoFetcher } from '../professional/feed-photos-fetch';
import type { ObjectStorage } from './storage';
import {
  retireDeletedListingMedia,
  scheduleListingMediaRetirement,
} from './listing-deletion-media';

const listingId = '12345678-1000-4000-8000-012345678900';
const manualId = '12345678-1000-4000-8000-012345678901';
const feedId = '12345678-1000-4000-8000-012345678902';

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
    [{ media_id: manualId, object_keys: [unused, shared] }],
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
  deepEqual(calls[2]!.arguments, [manualId, [shared]]);
});
