import { hash } from '../../common/security';
import { Injectable, Module } from '@nestjs/common';
import { storeImageVariants } from './image-variants';
import { retireActiveEditMedia } from './active-edit-storage';
import { retireDeletedListingMedia } from './listing-deletion-media';
import { Database } from '../database/database';
import { Audit } from '../audit/audit';
import {
  activeEditMediaLimits,
  type ActiveEditMedia,
} from '../listings/active-edit-media';
import { ObjectStorage, StorageModule } from './storage';
import type { MediaRow } from './media';
import {
  PhotoSceneClassifier,
  photoSceneSettings,
  type PhotoScene,
} from './photo-scene';

type PhotoJob = { id: string; media_id: string; attempts: number };
type QueuedMedia = MediaRow & {
  feed_photo_position: number | null;
  scene_status: 'pending' | 'done' | null;
};

@Injectable()
export class MediaWorker {
  private readonly classifier = new PhotoSceneClassifier(photoSceneSettings());

  constructor(
    private readonly db: Database,
    private readonly storage: ObjectStorage,
    private readonly audit: Audit,
  ) {}
  async once() {
    const job = await this.db.transaction(async (sql) => {
      await retireDeletedListingMedia(sql);
      await retireActiveEditMedia(sql);
      const [claimed] = await this.db.rows<PhotoJob>(
        `SELECT j.* FROM media_jobs j JOIN media m ON m.id=j.media_id
        LEFT JOIN listing_active_edits e ON e.id=m.active_edit_id
        JOIN listings l ON l.id=coalesce(m.listing_id,e.listing_id)
        WHERE ((j.state='pending' AND j.available_at<=now()) OR (j.state='running' AND j.lease_until<now()))
          AND l.deleted_at IS NULL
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
        await sql.query(
          `UPDATE media SET state='failed',
             scene_status=CASE WHEN scene_status='pending' THEN 'done' ELSE scene_status END
           WHERE id=$1`,
          [claimed.media_id],
        );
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
        "UPDATE media_jobs SET state='running',attempts=attempts+1,lease_until=clock_timestamp()+interval '1 minute' WHERE id=$1",
        [claimed.id],
      );
      await sql.query(
        this.classifier.enabled
          ? `UPDATE media SET state='processing',
               scene_status=CASE WHEN kind='photo' AND feed_photo_position IS NULL
                                 THEN 'pending' ELSE scene_status END
             WHERE id=$1`
          : "UPDATE media SET state='processing' WHERE id=$1",
        [claimed.media_id],
      );
      return { ...claimed, attempts: claimed.attempts + 1 };
    });
    if (!job) return false;
    try {
      const [media] = await this.db.rows<QueuedMedia>(
        'SELECT * FROM media WHERE id=$1',
        [job.media_id],
      );
      if (!media) return true;
      const bytes = await this.storage.get(media.original_key);
      const classify =
        this.classifier.enabled &&
        media.kind === 'photo' &&
        media.feed_photo_position === null;
      const classification = classify
        ? await this.classifier.classify(bytes)
        : null;
      const heartbeat = async () => {
        const renewed = await this.db.pool.query(
          `UPDATE media_jobs SET lease_until=clock_timestamp()+interval '1 minute'
           WHERE id=$1 AND state='running' AND attempts=$2 AND lease_until>clock_timestamp()
             AND EXISTS (SELECT 1 FROM media m
               LEFT JOIN listing_active_edits e ON e.id=m.active_edit_id
               JOIN listings l ON l.id=coalesce(m.listing_id,e.listing_id)
               WHERE m.id=media_jobs.media_id AND l.deleted_at IS NULL
                 AND (m.active_edit_id IS NULL OR
                   (m.active_edit_discarded_at IS NULL AND e.state IN ('draft','pending'))))
           RETURNING id`,
          [job.id, job.attempts],
        );
        if (!renewed.rowCount) throw new Error('Media job lease lost');
      };
      const kind =
        classification === 'floor_plan' &&
        (await this.reserveFloorPlan(job, media))
          ? 'floor_plan'
          : media.kind;
      const variants = await storeImageVariants(
        this.storage,
        media.id,
        bytes,
        kind,
        heartbeat,
        { gallery: true },
      );
      await this.finish(
        job,
        variants,
        hash(bytes),
        classify || media.scene_status === 'pending',
        classification === 'floor_plan' ? null : classification,
      );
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
        await sql.query(
          `UPDATE media SET state=$2, scene_status=
             CASE WHEN $2='failed' AND scene_status='pending' THEN 'done' ELSE scene_status END
           WHERE id=$1`,
          [job.media_id, terminal ? 'failed' : 'queued'],
        );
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

  private reserveFloorPlan(job: PhotoJob, media: QueuedMedia) {
    return this.db.transaction(async (sql) => {
      const [listing] = await this.db.rows<{ id: string }>(
        media.active_edit_id
          ? `SELECT l.id FROM listings l JOIN listing_active_edits e ON e.listing_id=l.id
             WHERE e.id=$1 AND l.status='published' FOR UPDATE OF l`
          : `SELECT id FROM listings WHERE id=$1 AND status IN ('draft','paused','rejected') FOR UPDATE`,
        [media.active_edit_id ?? media.listing_id],
        sql,
      );
      if (!listing) return false;
      let selection: ActiveEditMedia | undefined;
      if (media.active_edit_id) {
        const [edit] = await this.db.rows<{
          fields: { media?: ActiveEditMedia };
        }>(
          "SELECT fields FROM listing_active_edits WHERE id=$1 AND state='draft' FOR UPDATE",
          [media.active_edit_id],
          sql,
        );
        if (!edit) return false;
        selection = edit.fields.media;
      }
      const [existing] = await this.db.rows<{
        count: string;
        duplicate: boolean;
      }>(
        `SELECT count(*) AS count, coalesce(bool_or(
                 m.content_sha256=source.content_sha256 AND
                 m.state IN ('queued','processing','ready')
               ),false) AS duplicate
         FROM media m CROSS JOIN media source
         WHERE source.id=$3 AND m.id<>source.id AND m.active_edit_discarded_at IS NULL
           AND (
             (m.listing_id=$1 AND NOT (m.id=ANY($5::uuid[])) AND
               (m.id=ANY($4::uuid[]) OR ($4::uuid[] IS NULL AND m.kind='floor_plan')))
             OR (m.active_edit_id=$2 AND (m.kind='floor_plan' OR m.id=ANY($4::uuid[])))
           )`,
        [
          listing.id,
          media.active_edit_id ?? null,
          media.id,
          selection?.floorPlanIds ?? null,
          selection?.photoIds ?? [],
        ],
        sql,
      );
      if (
        !existing ||
        existing.duplicate ||
        Number(existing.count) >= activeEditMediaLimits.floor_plan
      )
        return false;
      const lease = await sql.query(
        `SELECT id FROM media_jobs WHERE id=$1 AND media_id=$2 AND state='running'
           AND attempts=$3 AND lease_until>clock_timestamp() FOR UPDATE`,
        [job.id, job.media_id, job.attempts],
      );
      if (!lease.rowCount) throw new Error('Media job lease expired');
      const reserved = await sql.query(
        `UPDATE media SET kind='floor_plan',manual_photo_position=NULL,scene_status='pending'
         WHERE id=$1 AND state='processing' AND kind='photo' AND feed_photo_position IS NULL
           AND active_edit_discarded_at IS NULL AND
           listing_id IS NOT DISTINCT FROM $2::uuid AND active_edit_id IS NOT DISTINCT FROM $3::uuid`,
        [media.id, media.listing_id, media.active_edit_id ?? null],
      );
      if (!reserved.rowCount)
        throw new Error('Media job no longer matches the photo');
      return true;
    });
  }

  private async finish(
    job: PhotoJob,
    variants: MediaRow['variants'],
    digest: string,
    classified: boolean,
    scene: PhotoScene | null,
  ) {
    await this.db.transaction(async (sql) => {
      const result = await sql.query(
        `UPDATE media_jobs SET state='done',lease_until=NULL
         WHERE id=$1 AND state='running' AND attempts=$2 AND lease_until>clock_timestamp()
           AND EXISTS (SELECT 1 FROM media m WHERE m.id=media_jobs.media_id
                       AND m.state='processing' AND m.active_edit_discarded_at IS NULL)
         RETURNING id`,
        [job.id, job.attempts],
      );
      if (!result.rowCount) return;
      const base = [job.media_id, JSON.stringify(variants), digest];
      await sql.query(
        classified
          ? `UPDATE media SET state='ready',variants=$2,content_sha256=coalesce(content_sha256,$3),
               scene=$4,scene_status='done' WHERE id=$1`
          : "UPDATE media SET state='ready',variants=$2,content_sha256=coalesce(content_sha256,$3) WHERE id=$1",
        classified ? [...base, scene] : base,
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
  }
}
@Module({
  imports: [StorageModule],
  providers: [MediaWorker],
  exports: [MediaWorker],
})
export class WorkerModule {}
