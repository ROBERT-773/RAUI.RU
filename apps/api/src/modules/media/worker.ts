import { hash } from '../../common/security';
import { Injectable, Module } from '@nestjs/common';
import { storeImageVariants } from './image-variants';
import { retireActiveEditMedia } from './active-edit-storage';
import { Database } from '../database/database';
import { Audit } from '../audit/audit';
import { ObjectStorage, StorageModule } from './storage';
import type { MediaRow } from './media';
@Injectable()
export class MediaWorker {
  constructor(
    private readonly db: Database,
    private readonly storage: ObjectStorage,
    private readonly audit: Audit,
  ) {}
  async once() {
    const job = await this.db.transaction(async (sql) => {
      await retireActiveEditMedia(sql);
      const [claimed] = await this.db.rows<{
        id: string;
        media_id: string;
        attempts: number;
      }>(
        `SELECT j.* FROM media_jobs j JOIN media m ON m.id=j.media_id
        LEFT JOIN listing_active_edits e ON e.id=m.active_edit_id
        WHERE ((j.state='pending' AND j.available_at<=now()) OR (j.state='running' AND j.lease_until<now()))
          AND (m.active_edit_id IS NULL OR
            (m.active_edit_discarded_at IS NULL AND e.state IN ('draft','pending')))
        ORDER BY j.available_at FOR UPDATE OF j SKIP LOCKED LIMIT 1`,
        [],
        sql,
      );
      if (!claimed) return null;
      if (claimed.attempts >= 3) {
        await sql.query(
          "UPDATE media_jobs SET state='dead',lease_until=NULL,last_error='lease_expired' WHERE id=$1",
          [claimed.id],
        );
        await sql.query("UPDATE media SET state='failed' WHERE id=$1", [
          claimed.media_id,
        ]);
        await this.audit.record(
          sql,
          null,
          'media.dead',
          'media',
          claimed.media_id,
          { reason: 'lease_expired' },
        );
        return null;
      }
      await sql.query(
        "UPDATE media_jobs SET state='running',attempts=attempts+1,lease_until=now()+interval '5 minutes' WHERE id=$1",
        [claimed.id],
      );
      await sql.query("UPDATE media SET state='processing' WHERE id=$1", [
        claimed.media_id,
      ]);
      return { ...claimed, attempts: claimed.attempts + 1 };
    });
    if (!job) return false;
    try {
      const [media] = await this.db.rows<MediaRow>(
        'SELECT * FROM media WHERE id=$1',
        [job.media_id],
      );
      if (!media) return true;
      const bytes = await this.storage.get(media.original_key);
      const variants = await storeImageVariants(
        this.storage,
        media.id,
        bytes,
        media.kind,
        media.active_edit_id
          ? async () => {
              const renewed = await this.db.pool.query(
                `UPDATE media_jobs SET lease_until=clock_timestamp()+interval '5 minutes'
                 WHERE id=$1 AND state='running' AND attempts=$2 AND lease_until>clock_timestamp()
                   AND EXISTS (SELECT 1 FROM media m JOIN listing_active_edits e ON e.id=m.active_edit_id
                     WHERE m.id=media_jobs.media_id
                       AND m.active_edit_discarded_at IS NULL AND e.state IN ('draft','pending'))
                 RETURNING id`,
                [job.id, job.attempts],
              );
              if (!renewed.rowCount) throw new Error('Media job lease expired');
            }
          : undefined,
      );
      await this.db.transaction(async (sql) => {
        const result = await sql.query(
          "UPDATE media_jobs SET state='done',lease_until=NULL WHERE id=$1 AND state='running' AND attempts=$2 RETURNING id",
          [job.id, job.attempts],
        );
        if (!result.rowCount) return;
        await sql.query(
          "UPDATE media SET state='ready',variants=$2,content_sha256=coalesce(content_sha256,$3) WHERE id=$1",
          [job.media_id, JSON.stringify(variants), hash(bytes)],
        );
        await this.audit.record(
          sql,
          null,
          'media.processed',
          'media',
          job.media_id,
          { variants: Object.keys(variants) },
        );
      });
    } catch {
      await this.db.transaction(async (sql) => {
        const terminal = job.attempts >= 3;
        const result = await sql.query(
          "UPDATE media_jobs SET state=$2,available_at=now()+$3*interval '1 second',lease_until=NULL,last_error='processing_failed' WHERE id=$1 AND state='running' AND attempts=$4 RETURNING id",
          [
            job.id,
            terminal ? 'dead' : 'pending',
            Math.pow(2, job.attempts) * 5,
            job.attempts,
          ],
        );
        if (!result.rowCount) return;
        await sql.query('UPDATE media SET state=$2 WHERE id=$1', [
          job.media_id,
          terminal ? 'failed' : 'queued',
        ]);
        await this.audit.record(
          sql,
          null,
          terminal ? 'media.dead' : 'media.retry',
          'media',
          job.media_id,
          { attempt: job.attempts },
        );
      });
    }
    return true;
  }
}
@Module({
  imports: [StorageModule],
  providers: [MediaWorker],
  exports: [MediaWorker],
})
export class WorkerModule {}
