import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hash, parse } from '../../common/security';
import { Database, Sql } from '../database/database';
import { validateImage, type MediaRow } from '../media/media';
import {
  confirmedImage,
  imageMessage,
  peopleMessage,
  unrelatedMessage,
} from '../trust/publication-policy';
import { reviewImageDetails } from '../trust/image-review';
import { recordVehicleHint } from '../trust/photo-observation';
import { ObjectStorage } from '../media/storage';
import {
  storeImageVariants,
  storedVariantKeys,
  variantKeys,
} from '../media/image-variants';
import { feedPhotosSchema, type FeedPhotoInput } from './contracts';
import { FeedPhotoFetcher, type FeedImage } from './feed-photos-fetch';

export interface PreparedFeedPhoto {
  id: string;
  kind: FeedPhotoInput['kind'];
  sha256: string;
  mime: FeedImage['mime'];
  originalKey: string;
  variants: MediaRow['variants'];
  reused: boolean;
  vehicleConfidence?: number;
}

interface FeedRecordKey {
  feedId: string;
  externalReference: string;
  foldReference: boolean;
}

interface StoredFeedPhoto extends Pick<
  MediaRow,
  'id' | 'original_key' | 'state' | 'variants'
> {
  kind: FeedPhotoInput['kind'];
  mime: FeedImage['mime'];
  content_sha256: string;
  feed_photo_position: number;
  manual_photo_position: number | null;
}

const galleryQuery =
  'SELECT id,kind,content_sha256,feed_photo_position,manual_photo_position,mime,state,original_key,variants FROM media WHERE feed_photo_position IS NOT NULL';

@Injectable()
export class FeedPhotos {
  constructor(
    private readonly db: Database,
    private readonly storage: ObjectStorage,
    private readonly fetcher: FeedPhotoFetcher,
  ) {}

  private async existing(source: FeedRecordKey): Promise<StoredFeedPhoto[]> {
    return this.db.rows<StoredFeedPhoto>(
      `${galleryQuery} AND state='ready' AND listing_id=(
        SELECT (array_agg(r.listing_id))[1] FROM professional_feed_records r
        JOIN listings l ON l.id=r.listing_id AND l.source_id=r.source_id
        JOIN professional_feed_definitions f ON f.id=r.feed_id
        WHERE r.feed_id=$1 AND ${source.foldReference ? 'lower(r.external_reference)=lower($2)' : 'r.external_reference=$2'}
        AND l.organization_id IS NOT DISTINCT FROM f.organization_id
        AND (f.organization_id IS NOT NULL OR l.seller_id=f.created_by)
        HAVING count(*)=1)`,
      [source.feedId, source.externalReference],
    );
  }

  private async available(photo: StoredFeedPhoto): Promise<boolean> {
    const keys = storedVariantKeys(photo.id, photo.kind, photo.variants);
    if (
      !keys ||
      photo.original_key !==
        'originals/' + photo.id + '.' + photo.mime.split('/')[1]
    )
      return false;
    return (
      await Promise.all(
        [photo.original_key, ...keys].map((key) => this.storage.exists(key)),
      )
    ).every(Boolean);
  }

  async prepare(
    inputs: FeedPhotoInput[],
    heartbeat?: () => Promise<void>,
    source?: FeedRecordKey,
  ): Promise<PreparedFeedPhoto[]> {
    const photos = parse(feedPhotosSchema, inputs);
    const existing = source && photos.length ? await this.existing(source) : [];
    const staged: string[] = [],
      prepared: PreparedFeedPhoto[] = [],
      digests = new Set<string>();
    try {
      for (const { url, kind } of photos) {
        await heartbeat?.();
        const { bytes, mime } = await this.fetcher.fetch(url);
        const extension = mime.split('/')[1];
        await validateImage(bytes, mime, 'source.' + extension);
        const sha256 = hash(bytes);
        const confirmed = await confirmedImage(this.db.pool, [sha256]);
        const report = confirmed
          ? undefined
          : await reviewImageDetails(bytes, 'source.' + extension);
        const violation = confirmed ?? report?.violation;
        if (violation)
          throw new BadRequestException(
            violation === 'person'
              ? peopleMessage
              : violation === 'off_topic'
                ? unrelatedMessage
                : imageMessage,
          );
        if (digests.has(sha256))
          throw new BadRequestException(
            'В XML повторяется одно и то же изображение.',
          );
        digests.add(sha256);
        const saved = existing.find(
          (row) =>
            row.content_sha256 === sha256 &&
            row.kind === kind &&
            row.mime === mime,
        );
        if (saved && (await this.available(saved))) {
          prepared.push({
            id: saved.id,
            kind,
            sha256,
            mime,
            originalKey: saved.original_key,
            variants: saved.variants,
            reused: true,
          });
          continue;
        }
        const id = randomUUID(),
          originalKey = 'originals/' + id + '.' + extension;
        // Reserve all possible keys before any external write, including a partial PUT.
        await this.db.pool.query(
          "INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at) VALUES($1,$2,clock_timestamp()+interval '1 day')",
          [id, [originalKey, ...variantKeys(id, kind === 'photo')]],
        );
        staged.push(id);
        await this.storage.put(originalKey, bytes, mime);
        const variants = await storeImageVariants(
          this.storage,
          id,
          bytes,
          kind,
          heartbeat,
        );
        prepared.push({
          id,
          kind,
          sha256,
          mime,
          originalKey,
          variants,
          reused: false,
          ...(report?.vehicleConfidence && {
            vehicleConfidence: report.vehicleConfidence,
          }),
        });
      }
      return prepared;
    } catch (error) {
      await this.abandon(staged);
      throw error;
    }
  }

  async replace(
    sql: Sql,
    listingId: string,
    photos: PreparedFeedPhoto[],
  ): Promise<boolean> {
    const listing = await sql.query<{ seller_id: string }>(
      'SELECT seller_id FROM listings WHERE id=$1 FOR UPDATE',
      [listingId],
    );
    if (!listing.rowCount)
      throw new ConflictException(
        'Объявление для замены фотографий не найдено.',
      );
    const { rows } = await sql.query<StoredFeedPhoto>(
      `${galleryQuery} AND listing_id=$1 ORDER BY feed_photo_position,id FOR UPDATE`,
      [listingId],
    );
    const remaining = new Map(rows.map((row) => [row.id, row]));
    for (const photo of photos) {
      if (!photo.reused) continue;
      const saved = remaining.get(photo.id);
      if (
        !saved ||
        saved.state !== 'ready' ||
        saved.kind !== photo.kind ||
        saved.content_sha256 !== photo.sha256 ||
        saved.mime !== photo.mime ||
        saved.original_key !== photo.originalKey ||
        !isDeepStrictEqual(saved.variants, photo.variants)
      ) {
        // The worker retries the saved XML snapshot. No item, promotion or deletion is committed.
        throw new Error('Feed photo changed during preparation');
      }
    }
    if (
      rows.length === photos.length &&
      photos.every(
        (p, i) => p.reused && remaining.get(p.id)?.feed_photo_position === i,
      )
    )
      return false;
    const manual = await sql.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM media WHERE listing_id=$1 AND kind='photo' AND feed_photo_position IS NULL",
      [listingId],
    );
    if (
      manual.rows[0]!.count +
        photos.filter((photo) => photo.kind === 'photo').length >
      21
    )
      throw new BadRequestException(
        'В объявлении можно разместить до 21 фотографии.',
      );
    for (const [i, photo] of photos.entries()) {
      if (photo.reused) {
        if (remaining.get(photo.id)!.feed_photo_position !== i)
          await sql.query(
            'UPDATE media SET feed_photo_position=$2 WHERE id=$1',
            [photo.id, i],
          );
        remaining.delete(photo.id);
        continue;
      }
      const held = await sql.query(
        'DELETE FROM professional_photo_cleanup WHERE media_id=$1 AND NOT cleaning AND available_at>clock_timestamp() RETURNING media_id',
        [photo.id],
      );
      if (!held.rowCount)
        throw new ConflictException(
          'Срок подготовки фотографий истёк. Повторите импорт.',
        );
      // A repaired rendition of the same feed image keeps its author's position.
      const replaced = rows.find(
        (old) => old.kind === photo.kind && old.content_sha256 === photo.sha256,
      );
      await sql.query(
        "INSERT INTO media(id,listing_id,uploaded_by,kind,original_key,mime,state,variants,content_sha256,feed_photo_position,manual_photo_position) VALUES($1,$2,$3,$4,$5,$6,'ready',$7,$8,$9,$10)",
        [
          photo.id,
          listingId,
          listing.rows[0]!.seller_id,
          photo.kind,
          photo.originalKey,
          photo.mime,
          JSON.stringify(photo.variants),
          photo.sha256,
          i,
          replaced?.manual_photo_position ?? null,
        ],
      );
      await recordVehicleHint(sql, photo.id, photo.vehicleConfidence);
    }
    if (remaining.size)
      await sql.query('DELETE FROM media WHERE id=ANY($1::uuid[])', [
        [...remaining.keys()],
      ]);
    return true;
  }

  async release(photos: PreparedFeedPhoto[]) {
    await this.abandon(
      photos.filter((photo) => !photo.reused).map((photo) => photo.id),
    );
  }
  private async abandon(ids: string[]) {
    if (!ids.length) return;
    // Promoted media no longer have a reservation. On a failed transaction all reservations remain.
    // The one-day deadline covers process termination and a database outage during eager cleanup.
    try {
      await this.db.pool.query(
        'UPDATE professional_photo_cleanup SET available_at=clock_timestamp() WHERE media_id=ANY($1::uuid[]) AND NOT cleaning',
        [ids],
      );
      await this.cleanup();
    } catch {
      console.error('feed_photo_cleanup_deferred');
    }
  }
  async cleanup(): Promise<void> {
    // Commit the claim before touching storage. All object deletes may safely run again after a crash.
    const results = await this.db.pool.query<{
      media_id: string;
      object_keys: string[];
    }>(
      `WITH due AS (SELECT media_id FROM professional_photo_cleanup WHERE available_at<=clock_timestamp() ORDER BY available_at LIMIT 48 FOR UPDATE SKIP LOCKED)
       UPDATE professional_photo_cleanup q SET cleaning=true,available_at=clock_timestamp()+interval '15 minutes'
       FROM due WHERE q.media_id=due.media_id RETURNING q.media_id,q.object_keys`,
    );
    for (let i = 0; i < results.rows.length; i += 6) {
      await Promise.all(
        results.rows.slice(i, i + 6).map(async (row) => {
          try {
            const keys = [
              ...new Set(
                row.object_keys.filter((key) => typeof key === 'string'),
              ),
            ];
            // Legacy or imported records can point at the same bytes. An
            // archived listing is not proof that its object key is unowned.
            const unowned = await this.db.pool.query<{ key: string }>(
              `SELECT candidate.key FROM unnest($1::text[]) AS candidate(key)
               WHERE NOT EXISTS (
                 SELECT 1 FROM media m WHERE m.original_key=candidate.key OR EXISTS (
                   SELECT 1 FROM jsonb_each(
                     CASE WHEN jsonb_typeof(m.variants)='object' THEN m.variants ELSE '{}'::jsonb END
                   ) AS variant(name,value)
                   WHERE variant.value->>'key'=candidate.key OR
                     (jsonb_typeof(variant.value)='string' AND variant.value #>> '{}' = candidate.key)
                 )
               )`,
              [keys],
            );
            const removable = new Set(unowned.rows.map(({ key }) => key));
            const deletions = await Promise.allSettled(
              [...removable].map((key) => this.storage.delete(key)),
            );
            if (deletions.some((result) => result.status === 'rejected')) {
              console.error('feed_photo_cleanup_deferred');
              return;
            }
            const retained = keys.filter((key) => !removable.has(key));
            if (retained.length) {
              await this.db.pool.query(
                `UPDATE professional_photo_cleanup
                 SET object_keys=$2, cleaning=false, available_at=clock_timestamp()+interval '1 day'
                 WHERE media_id=$1 AND cleaning`,
                [row.media_id, retained],
              );
            } else {
              await this.db.pool.query(
                'DELETE FROM professional_photo_cleanup WHERE media_id=$1 AND cleaning',
                [row.media_id],
              );
            }
          } catch {
            console.error('feed_photo_cleanup_deferred');
          }
        }),
      );
    }
  }
}
