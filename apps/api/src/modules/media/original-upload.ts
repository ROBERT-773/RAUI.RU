import { ConflictException } from '@nestjs/common';
import type { Sql } from '../database/database';
import type { ObjectStorage } from './storage';

/**
 * Reserve outside the idempotency transaction. Only the transaction touching
 * the original may consume its reservation; rollback restores the queue row.
 */
export async function reserveOriginalUpload(
  pool: Sql,
  id: string,
  kind: 'photo' | 'floor_plan',
  mime: string,
) {
  const keyFor = (type: string) => `originals/${id}.${type.split('/')[1]}`;
  // The optimizer only runs after checking for duplicates and may retain the input.
  const keys = new Set([keyFor(mime)]);
  if (kind === 'photo') keys.add(keyFor('image/webp'));
  const { rows } = await pool.query<{ deadline: string }>(
    `INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at)
     VALUES($1,$2,clock_timestamp()+interval '15 minutes')
     RETURNING available_at::text AS deadline`,
    [id, [...keys]],
  );
  const deadline = rows[0]!.deadline;
  let attempted = false;
  return {
    async write(
      sql: Sql,
      storage: Pick<ObjectStorage, 'put'>,
      source: { bytes: Buffer; mime: string },
    ) {
      const key = keyFor(source.mime);
      // Hold the queue row lock until the media and job are committed. Allow
      // a grace period for a timed-out PUT to finish even after a rollback.
      const consumed = await sql.query(
        `DELETE FROM professional_photo_cleanup
         WHERE media_id=$1 AND NOT cleaning AND available_at=$2::timestamptz
           AND available_at>clock_timestamp()+interval '1 minute'
           AND $3=ANY(object_keys)`,
        [id, deadline, key],
      );
      if (!consumed.rowCount)
        throw new ConflictException('Срок загрузки истёк. Повторите загрузку.');
      attempted = true;
      await storage.put(key, source.bytes, source.mime);
      return key;
    },
    async releaseUnused() {
      // Only a skipped write (replay, duplicate or refusal) is safe to forget.
      // After a PUT, the transaction outcome alone decides whether to retry cleanup.
      if (attempted) return;
      await pool
        .query(
          `DELETE FROM professional_photo_cleanup
           WHERE media_id=$1 AND NOT cleaning AND available_at=$2::timestamptz`,
          [id, deadline],
        )
        .catch(() => console.error('media_reservation_release_deferred'));
    },
  };
}
