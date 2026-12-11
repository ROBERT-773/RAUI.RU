import { ConflictException } from '@nestjs/common';
import type { Sql } from '../database/database';
import { listingVariantKeys, variantKeys } from './image-variants';
import type { MediaRow } from './media';

type RetiredMedia = Pick<
  MediaRow,
  'id' | 'kind' | 'original_key' | 'variants'
> & {
  feed_photo_position: number | null;
};

async function queueObjects(sql: Sql, media: RetiredMedia, staged: boolean) {
  // Migration 038 already queues retired feed-photo keys on deletion.
  if (media.feed_photo_position !== null) return;
  const keys = new Set([
    media.original_key,
    ...listingVariantKeys(media.id, media.variants),
    ...(staged ? variantKeys(media.id, media.kind === 'photo') : []),
  ]);
  await sql.query(
    `INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at)
     VALUES($1,$2,clock_timestamp()+CASE WHEN $3 THEN interval '15 minutes' ELSE interval '0' END)`,
    [media.id, [...keys], staged],
  );
}

/**
 * Cancel or finish an edit before retiring its unused uploads. A live lease
 * leaves those rows for the media worker to collect once processing is safe.
 */
export async function retireActiveEditMedia(sql: Sql, editId?: string) {
  const { rows } = await sql.query<RetiredMedia>(
    `SELECT m.id,m.kind,m.original_key,m.variants,m.feed_photo_position
     FROM media m JOIN listing_active_edits e ON e.id=m.active_edit_id
     JOIN media_jobs j ON j.media_id=m.id
     WHERE ($1::uuid IS NULL OR e.id=$1)
       AND (e.state IN ('applied','rejected','cancelled') OR m.active_edit_discarded_at IS NOT NULL)
       AND (j.state<>'running' OR j.lease_until<=clock_timestamp())
     ORDER BY m.created_at,m.id LIMIT 32 FOR UPDATE OF j SKIP LOCKED`,
    [editId ?? null],
  );
  for (const media of rows) {
    await queueObjects(sql, media, true);
    await sql.query('DELETE FROM media_jobs WHERE media_id=$1', [media.id]);
    await sql.query('DELETE FROM media WHERE id=$1', [media.id]);
  }
  return rows.length;
}

/** Call inside the same transaction that applies the new listing media selection. */
export async function retireListingMedia(
  sql: Sql,
  listingId: string,
  mediaIds: string[],
) {
  if (!mediaIds.length) return;
  const { rows } = await sql.query<RetiredMedia>(
    `SELECT m.id,m.kind,m.original_key,m.variants,m.feed_photo_position
     FROM media m WHERE m.listing_id=$1 AND m.id=ANY($2::uuid[]) AND m.state='ready'
     FOR UPDATE`,
    [listingId, mediaIds],
  );
  if (rows.length !== mediaIds.length)
    throw new ConflictException('Список медиа объявления изменился.');
  for (const media of rows) {
    await queueObjects(sql, media, false);
    await sql.query(
      "DELETE FROM media_jobs WHERE media_id=$1 AND state='done'",
      [media.id],
    );
    await sql.query('DELETE FROM media WHERE id=$1', [media.id]);
  }
}
