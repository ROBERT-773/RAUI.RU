import type { Sql } from '../database/database';
import { variantKeys } from './image-variants';
import type { MediaRow } from './media';

type ListingAsset = Pick<MediaRow, 'id' | 'original_key'> & {
  variants: unknown;
  feed_photo_position: number | null;
};

/** Call in the transaction that marks the listing deleted. */
export async function scheduleListingMediaRetirement(
  sql: Sql,
  listingId: string,
) {
  await sql.query(
    `INSERT INTO listing_media_retirements(listing_id)
     VALUES($1) ON CONFLICT DO NOTHING`,
    [listingId],
  );
}

export function listingMediaObjectKeys(
  asset: ListingAsset,
  scope: 'possible' | 'recorded' = 'possible',
) {
  const { id } = asset;
  const variants = asset.variants;
  const known =
    variants && typeof variants === 'object' && !Array.isArray(variants)
      ? Object.values(variants).flatMap((variant: unknown) => {
          if (typeof variant === 'string') return [variant];
          if (
            variant &&
            typeof variant === 'object' &&
            'key' in variant &&
            typeof variant.key === 'string'
          )
            return [variant.key];
          return [];
        })
      : [];
  const keys = new Set([asset.original_key, ...known]);
  // A failed attempt can leave objects before the variant map is committed.
  // A successful type change can also hide the previous renditions.
  if (
    scope === 'possible' ||
    known.some((key) => key.includes('/reclassified/'))
  ) {
    for (const reclassified of [false, true])
      for (const stamped of [false, true])
        for (const key of variantKeys(id, stamped, reclassified)) keys.add(key);
  }
  return [...keys].filter(
    (key) =>
      key.startsWith(`originals/${id}.`) || key.startsWith(`processed/${id}/`),
  );
}

/** Keep active leases intact and defer physical deletion to the durable queue. */
export async function retireDeletedListingMedia(sql: Sql) {
  const { rows } = await sql.query<{ listing_id: string }>(
    `SELECT r.listing_id FROM listing_media_retirements r
     JOIN listings l ON l.id=r.listing_id AND l.deleted_at IS NOT NULL
     WHERE NOT EXISTS (
       SELECT 1 FROM media m JOIN media_jobs j ON j.media_id=m.id
       WHERE m.listing_id=r.listing_id AND j.state='running'
         AND j.lease_until>clock_timestamp()
     )
     ORDER BY r.listing_id LIMIT 1 FOR UPDATE OF l,r SKIP LOCKED`,
  );
  const request = rows[0];
  if (!request) return;

  const jobs = await sql.query<{ leased: boolean }>(
    `SELECT j.state='running' AND j.lease_until>clock_timestamp() AS leased
     FROM media_jobs j JOIN media m ON m.id=j.media_id
     WHERE m.listing_id=$1 ORDER BY j.id FOR UPDATE OF j`,
    [request.listing_id],
  );
  // A claim that started before the listing deletion can still be committing.
  if (jobs.rows.some(({ leased }) => leased)) return;

  const media = await sql.query<ListingAsset>(
    `SELECT id,original_key,variants,feed_photo_position FROM media
     WHERE listing_id=$1 ORDER BY id FOR UPDATE`,
    [request.listing_id],
  );
  for (const asset of media.rows) {
    // Migration 038 queues imported media when its row is deleted.
    if (asset.feed_photo_position !== null) continue;
    await sql.query(
      `INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at)
       VALUES($1,$2,clock_timestamp()+interval '15 minutes')`,
      [asset.id, listingMediaObjectKeys(asset)],
    );
  }
  const ids = media.rows.map(({ id }) => id);
  if (ids.length) {
    await sql.query('DELETE FROM media_jobs WHERE media_id=ANY($1::uuid[])', [
      ids,
    ]);
    await sql.query('DELETE FROM media WHERE id=ANY($1::uuid[])', [ids]);
    for (const asset of media.rows) {
      if (asset.feed_photo_position === null) continue;
      await sql.query(
        `UPDATE professional_photo_cleanup
         SET object_keys=ARRAY(
               SELECT DISTINCT key FROM unnest(object_keys || $2::text[]) AS all_keys(key)
               WHERE key IS NOT NULL
             ),
             available_at=greatest(available_at,clock_timestamp()+interval '15 minutes')
         WHERE media_id=$1`,
        [asset.id, listingMediaObjectKeys(asset)],
      );
    }
  }
  await sql.query('DELETE FROM listing_media_retirements WHERE listing_id=$1', [
    request.listing_id,
  ]);
}
