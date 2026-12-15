import type { Sql } from '../database/database';
import type { ObjectStorage } from './storage';

export type PhotoCleanupClaim = {
  media_id: string;
  object_keys: string[];
  // Keep PostgreSQL's full precision. A Date truncates the lease to milliseconds.
  lease: string;
};

/** Call only after committing the claim. An interrupted attempt remains due. */
export async function cleanPhotoObjects(
  sql: Sql,
  storage: Pick<ObjectStorage, 'delete'>,
  row: PhotoCleanupClaim,
) {
  try {
    const keys = [
      ...new Set(row.object_keys.filter((key) => typeof key === 'string')),
    ];
    // Legacy or imported records can point at the same bytes. An
    // archived listing is not proof that its object key is unowned.
    const unowned = await sql.query<{ key: string }>(
      `SELECT candidate.key FROM unnest($1::text[]) AS candidate(key)
       WHERE EXISTS (
         SELECT 1 FROM professional_photo_cleanup
         WHERE media_id=$2 AND cleaning AND available_at=$3::timestamptz
           AND available_at>clock_timestamp()
       ) AND NOT EXISTS (
         SELECT 1 FROM media m WHERE m.original_key=candidate.key OR EXISTS (
           SELECT 1 FROM jsonb_each(
             CASE WHEN jsonb_typeof(m.variants)='object' THEN m.variants ELSE '{}'::jsonb END
           ) AS variant(name,value)
           WHERE variant.value->>'key'=candidate.key OR
             (jsonb_typeof(variant.value)='string' AND variant.value #>> '{}' = candidate.key)
         )
       )`,
      [keys, row.media_id, row.lease],
    );
    const removable = new Set(unowned.rows.map(({ key }) => key));
    const deletions = await Promise.allSettled(
      [...removable].map((key) => storage.delete(key)),
    );
    if (deletions.some((result) => result.status === 'rejected')) {
      console.error('feed_photo_cleanup_deferred');
      return;
    }
    // A worker taking over an expired claim owns its new deadline. A stale
    // completion must never clear or postpone that worker's reservation.
    const retained = keys.filter((key) => !removable.has(key));
    if (retained.length) {
      await sql.query(
        `UPDATE professional_photo_cleanup
         SET object_keys=$2, cleaning=false, available_at=clock_timestamp()+interval '1 day'
         WHERE media_id=$1 AND cleaning AND available_at=$3::timestamptz
           AND available_at>clock_timestamp()`,
        [row.media_id, retained, row.lease],
      );
    } else {
      await sql.query(
        `DELETE FROM professional_photo_cleanup
         WHERE media_id=$1 AND cleaning AND available_at=$2::timestamptz
           AND available_at>clock_timestamp()`,
        [row.media_id, row.lease],
      );
    }
  } catch {
    console.error('feed_photo_cleanup_deferred');
  }
}
