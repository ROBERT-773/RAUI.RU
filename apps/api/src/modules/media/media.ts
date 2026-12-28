import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Injectable,
  Module,
  Param,
  Post,
  Put,
  Req,
  Res,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiOperation } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  trustedRequestIp,
  Idempotency,
  Public,
  hash,
  parse,
  listingSeller,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import { Audit } from '../audit/audit';
import { ListingAccess, ListingAccessModule } from '../listings/access';
import { activeEditMediaLimits } from '../listings/active-edit-media';
import { ObjectStorage, StorageModule, MediaDelivery } from './storage';
import { convertListingHeif } from './listing-heif';
import { reserveOriginalUpload } from './original-upload';
import { listingPhotoOrder, photoOrderInput } from './photo-order';
import {
  confirmedImage,
  lockSubmitter,
  publicationResult,
  refusePublication,
} from '../trust/publication-policy';
import { reviewImageDetails } from '../trust/image-review';
import { recordVehicleHint } from '../trust/photo-observation';
import { photoScenes, type PhotoScene } from './photo-scene';
import { storeImageVariants, variantKeys } from './image-variants';
import { listingMediaObjectKeys } from './listing-deletion-media';
import { cleanPhotoObjects, type PhotoCleanupClaim } from './photo-cleanup';
import {
  brandLegacyRendition,
  isStampedKey,
  LegacyPhotoCache,
} from './listing-watermark';
export const uploadSchema = z
  .object({
    listingId: uuid,
    kind: z.enum(['photo', 'floor_plan']).default('photo'),
    filename: z.string().regex(/^[^/\\]{1,200}\.(jpg|jpeg|png|webp)$/i),
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    base64: z
      .string()
      .min(1)
      .max(14_000_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
// Profiles and certificates share uploadSchema. HEIF is a listing-only input.
export const listingUploadSchema = uploadSchema.extend({
  filename: z
    .string()
    .regex(/^[^/\\\p{Cc}]{1,200}\.(jpg|jpeg|png|webp|heic|heif)$/iu),
  mime: z.enum([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
  ]),
});
export const activeEditUploadSchema = listingUploadSchema.omit({
  listingId: true,
});
// One UTF-8 metadata line followed by the unmodified file. Normalize before
// validation so legacy JSON retries retain the exact same idempotency input.
export function decodeDraftPhoto(body: unknown): unknown {
  if (!Buffer.isBuffer(body)) return body;
  const split = body.subarray(0, 4096).indexOf(10);
  if (
    split < 1 ||
    split === body.length - 1 ||
    body.length - split - 1 > 10 * 1024 * 1024
  )
    throw new BadRequestException('Invalid photo frame');
  try {
    const meta = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(0, split)),
    );
    if (
      !meta ||
      typeof meta !== 'object' ||
      Array.isArray(meta) ||
      'base64' in meta
    )
      throw new Error();
    return { ...meta, base64: body.toString('base64', split + 1) };
  } catch {
    throw new BadRequestException('Invalid photo metadata');
  }
}
export const draftUploadSchema = listingUploadSchema
  .extend({
    uploadBatch: z
      .object({ id: uuid, position: z.number().int().min(0).max(20) })
      .strict()
      .optional(),
  })
  .refine((value) => !value.uploadBatch || value.kind === 'photo');
export const photoRotationInput = z
  .object({
    version: z.number().int().positive(),
    rotation: z.union([
      z.literal(0),
      z.literal(90),
      z.literal(180),
      z.literal(270),
    ]),
  })
  .strict();

export const mediaKindInput = z
  .object({
    version: z.number().int().positive(),
    kind: z.enum(['photo', 'floor_plan']),
  })
  .strict();
const variantSchema = z.enum(['thumb', 'small', 'large', 'avif']);
const uploadMatchKind = `(kind=$2 OR
  ($2='photo' AND kind='floor_plan' AND scene_status IN ('pending','done') AND scene IS NULL))`;
export async function validateImage(
  bytes: Buffer,
  mime: string,
  filename: string,
) {
  if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024)
    throw new BadRequestException('Image must be at most 10 MiB');
  const extension = filename.split('.').pop()!.toLowerCase();
  const expected =
    mime === 'image/jpeg' ? 'jpeg' : mime === 'image/png' ? 'png' : 'webp';
  if ((extension === 'jpg' ? 'jpeg' : extension) !== expected)
    throw new BadRequestException('Extension/MIME mismatch');
  try {
    const metadata = await sharp(bytes, {
      limitInputPixels: 40_000_000,
      animated: false,
    }).metadata();
    if (
      metadata.format !== expected ||
      !metadata.width ||
      !metadata.height ||
      (metadata.pages ?? 1) > 1
    )
      throw new Error();
    return metadata;
  } catch {
    throw new BadRequestException('Invalid or unsafe image');
  }
}
async function listingImage(input: z.infer<typeof activeEditUploadSchema>) {
  const raw = Buffer.from(input.base64, 'base64');
  const heif = input.mime === 'image/heic' || input.mime === 'image/heif';
  const converted = heif ? await convertListingHeif(raw, input.filename) : null;
  const bytes = converted?.jpeg ?? raw;
  const mime = heif ? 'image/jpeg' : input.mime;
  const filename = heif
    ? input.filename.replace(/\.hei[cf]$/i, '.jpg')
    : input.filename;
  await validateImage(bytes, mime, filename);
  const fingerprint = hash(raw);
  const fingerprints = heif ? [fingerprint, hash(bytes)] : [fingerprint];
  const review = await reviewImageDetails(bytes, input.filename);
  return {
    bytes,
    mime,
    fingerprint,
    fingerprints,
    vehicleConfidence: review.vehicleConfidence,
    decision:
      review.violation ?? (converted?.offTopic ? ('off_topic' as const) : null),
  };
}
async function photoSource(bytes: Buffer, mime: string) {
  const optimized = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({
      width: 2560,
      height: 2560,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 90 })
    .toBuffer()
    .catch(() => {
      throw new BadRequestException(
        'Не удалось прочитать пиксели изображения.',
      );
    });
  return optimized.length < bytes.length
    ? { bytes: optimized, mime: 'image/webp' }
    : { bytes, mime };
}
export interface MediaRow {
  kind: 'photo' | 'floor_plan';
  id: string;
  listing_id: string | null;
  active_edit_id?: string | null;
  original_key: string;
  rotation?: number;
  scene: PhotoScene | null;
  mime: string;
  state: string;
  variants: Record<
    string,
    { key: string; width: number; height: number; mime: string }
  >;
}
interface ActiveMediaEdit {
  listing_id: string;
  actor_id: string;
  state: string;
}
type AuthorMedia = Pick<
  MediaRow,
  'id' | 'kind' | 'state' | 'rotation' | 'variants' | 'scene'
> & {
  created_at: Date;
  sceneStatus?: 'pending' | 'done' | null;
};

@Injectable()
export class Media {
  private readonly legacyPhotos = new LegacyPhotoCache();
  constructor(
    private readonly db: Database,
    private readonly access: ListingAccess,
    private readonly storage: ObjectStorage,
    private readonly delivery: MediaDelivery,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
  ) {}
  async upload(actor: Actor, body: unknown, key: unknown, ip?: string) {
    listingSeller(actor);
    const input = parse(draftUploadSchema, decodeDraftPhoto(body));
    await this.access.get(actor, input.listingId);
    const {
      bytes,
      mime,
      fingerprint,
      fingerprints,
      decision,
      vehicleConfidence,
    } = await listingImage(input);
    const id = randomUUID();
    const original = await reserveOriginalUpload(
      this.db.pool,
      id,
      input.kind,
      mime,
    );
    try {
      const result = await this.idem.run(
        actor,
        'media.upload',
        key,
        input,
        async (sql) => {
          await lockSubmitter(sql, actor.id);
          const listing = await this.access.get(
            actor,
            input.listingId,
            sql,
            true,
          );
          if (!['draft', 'paused', 'rejected'].includes(listing.status))
            throw new ConflictException('Listing must be editable');
          const violation =
            (await confirmedImage(sql, fingerprints)) ?? decision;
          if (violation)
            return refusePublication(
              sql,
              this.audit,
              actor.id,
              ip,
              listing,
              'upload',
              violation,
            );
          const [existing] = await this.db.rows<
            Pick<MediaRow, 'id' | 'state' | 'kind'>
          >(
            `SELECT id,state,kind FROM media
             WHERE listing_id=$1 AND ${uploadMatchKind} AND content_sha256=$3
               AND feed_photo_position IS NULL AND state IN ('queued','processing','ready')
             ORDER BY (kind=$2) DESC,created_at,id LIMIT 1`,
            [listing.id, input.kind, fingerprint],
            sql,
          );
          if (existing) return existing;
          if (input.uploadBatch) {
            const [occupied] = await this.db.rows<{ id: string }>(
              'SELECT id FROM media WHERE listing_id=$1 AND upload_batch_id=$2 AND upload_batch_position=$3',
              [listing.id, input.uploadBatch.id, input.uploadBatch.position],
              sql,
            );
            if (occupied)
              throw new ConflictException('Эта позиция в пакете уже занята.');
          }
          if (input.kind === 'photo') {
            const [photos] = await this.db.rows<{ count: string }>(
              "SELECT count(*) AS count FROM media WHERE listing_id=$1 AND kind='photo'",
              [listing.id],
              sql,
            );
            if (Number(photos!.count) >= 21)
              throw new ConflictException(
                'A listing may have at most 21 photos',
              );
          }
          const source =
            input.kind === 'photo'
              ? await photoSource(bytes, mime)
              : { bytes, mime };
          const objectKey = await original.write(sql, this.storage, source);
          const [row] = await this.db.rows<MediaRow>(
            `INSERT INTO media(
               id,listing_id,uploaded_by,kind,original_key,mime,content_sha256,
               upload_batch_id,upload_batch_position,upload_batch_at
             )
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,
               CASE WHEN $8::uuid IS NOT NULL THEN (
                 SELECT COALESCE(
                   max(upload_batch_at) FILTER (WHERE upload_batch_id=$8),
                   GREATEST(clock_timestamp(),
                     max(COALESCE(upload_batch_at,created_at)) + interval '1 microsecond')
                 ) FROM media WHERE listing_id=$2
               ) END
             ) RETURNING *`,
            [
              id,
              listing.id,
              actor.id,
              input.kind,
              objectKey,
              source.mime,
              fingerprint,
              input.uploadBatch?.id ?? null,
              input.uploadBatch?.position ?? null,
            ],
            sql,
          );
          await sql.query('INSERT INTO media_jobs(media_id) VALUES($1)', [id]);
          await recordVehicleHint(sql, id, vehicleConfidence);
          await sql.query(
            "UPDATE listings SET status='draft',version=version+1,updated_at=now() WHERE id=$1",
            [listing.id],
          );
          await this.audit.history(
            sql,
            actor.id,
            listing.id,
            'listing.media.added',
            { status: listing.status, version: listing.version },
            { mediaId: id, status: 'draft', version: listing.version + 1 },
          );
          return { id: row!.id, state: row!.state, kind: row!.kind };
        },
        (sql) => this.access.get(actor, input.listingId, sql),
      );
      return publicationResult(result);
    } finally {
      await original.releaseUnused();
    }
  }

  // Only transient author-facing metadata. No file names, bytes or client text.
  async refusals(
    actor: Actor,
    listingId: string,
    change?: { remove: string } | { add: unknown },
  ) {
    listingSeller(actor);
    return this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, listingId, sql, !!change);
      if (!['draft', 'paused', 'rejected'].includes(listing.status)) {
        if (!change) return [];
        throw new ConflictException('Listing must be editable');
      }
      if (change && 'add' in change) {
        const items = parse(
          z
            .array(
              z
                .object({
                  id: uuid,
                  position: z.number().int().min(1).max(21),
                  reason: z.enum([
                    'size',
                    'name',
                    'format',
                    'person',
                    'unrelated',
                    'policy',
                    'invalid',
                  ]),
                })
                .strict(),
            )
            .min(1)
            .max(21),
          change.add,
        );
        await sql.query(
          `INSERT INTO draft_photo_refusals(listing_id,id,position,reason)
          SELECT $1,id,position,reason FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,position smallint,reason text)
          ON CONFLICT DO NOTHING`,
          [listingId, JSON.stringify(items)],
        );
        await sql.query(
          `DELETE FROM draft_photo_refusals WHERE listing_id=$1 AND id IN (
          SELECT id FROM draft_photo_refusals WHERE listing_id=$1 ORDER BY created_at DESC,id OFFSET 21)`,
          [listingId],
        );
      } else if (change) {
        await sql.query(
          'DELETE FROM draft_photo_refusals WHERE listing_id=$1 AND id=$2',
          [listingId, change.remove],
        );
      }
      return (
        await sql.query<{ id: string; position: number; reason: string }>(
          'SELECT id,position,reason FROM draft_photo_refusals WHERE listing_id=$1 ORDER BY created_at,id',
          [listingId],
        )
      ).rows;
    });
  }
  async list(actor: Actor, listingId: string) {
    await this.access.get(actor, listingId);
    return this.db.rows<AuthorMedia>(
      `SELECT m.id,m.kind,m.state,m.rotation,m.variants,m.scene,m.scene_status AS "sceneStatus",m.created_at
       FROM media m WHERE listing_id=$1 ORDER BY ${listingPhotoOrder}
       LIMIT ${activeEditMediaLimits.photo + activeEditMediaLimits.floor_plan}`,
      [listingId],
    );
  }
  private async activeEdit(
    actor: Actor,
    editId: string,
    sql: Sql = this.db.pool,
    lock = false,
  ) {
    const [edit] = await this.db.rows<ActiveMediaEdit>(
      'SELECT listing_id,actor_id,state FROM listing_active_edits WHERE id=$1',
      [editId],
      sql,
    );
    if (!edit || edit.actor_id !== actor.id || edit.state !== 'draft')
      throw new NotFoundException();
    const listing = await this.access.get(actor, edit.listing_id, sql, lock);
    if (listing.status !== 'published') throw new NotFoundException();
    if (lock) {
      const [locked] = await this.db.rows<ActiveMediaEdit>(
        'SELECT listing_id,actor_id,state FROM listing_active_edits WHERE id=$1 FOR UPDATE',
        [editId],
        sql,
      );
      if (!locked || locked.actor_id !== actor.id || locked.state !== 'draft')
        throw new NotFoundException();
    }
    return listing;
  }
  async uploadActiveEdit(
    actor: Actor,
    id: string,
    body: unknown,
    key: unknown,
    ip?: string,
  ) {
    listingSeller(actor);
    const editId = parse(uuid, id);
    const input = parse(activeEditUploadSchema, body);
    await this.activeEdit(actor, editId);
    const {
      bytes,
      mime,
      fingerprint,
      fingerprints,
      decision,
      vehicleConfidence,
    } = await listingImage(input);
    const mediaId = randomUUID();
    const original = await reserveOriginalUpload(
      this.db.pool,
      mediaId,
      input.kind,
      mime,
    );
    try {
      const result = await this.idem.run(
        actor,
        `media.active-edit:${editId}`,
        key,
        input,
        async (sql) => {
          await lockSubmitter(sql, actor.id);
          const listing = await this.activeEdit(actor, editId, sql, true);
          const violation =
            (await confirmedImage(sql, fingerprints)) ?? decision;
          if (violation)
            return refusePublication(
              sql,
              this.audit,
              actor.id,
              ip,
              listing,
              'edit_upload',
              violation,
            );
          const [existing] = await this.db.rows<
            Pick<MediaRow, 'id' | 'state' | 'kind'>
          >(
            `SELECT id,state,kind FROM media
             WHERE active_edit_id=$1 AND ${uploadMatchKind} AND content_sha256=$3
               AND active_edit_discarded_at IS NULL
               AND state IN ('queued','processing','ready')
             ORDER BY (kind=$2) DESC,created_at,id LIMIT 1`,
            [editId, input.kind, fingerprint],
            sql,
          );
          if (existing) return existing;
          const [staged] = await this.db.rows<{ count: string }>(
            `SELECT count(*) AS count FROM media
             WHERE active_edit_id=$1 AND kind=$2 AND active_edit_discarded_at IS NULL`,
            [editId, input.kind],
            sql,
          );
          const limit = activeEditMediaLimits[input.kind];
          if (Number(staged!.count) >= limit)
            throw new ConflictException(
              input.kind === 'photo'
                ? `В черновике можно загрузить до ${limit} фотографий.`
                : `В черновике можно загрузить до ${limit} планировок.`,
            );
          const source =
            input.kind === 'photo'
              ? await photoSource(bytes, mime)
              : { bytes, mime };
          const objectKey = await original.write(sql, this.storage, source);
          const [row] = await this.db.rows<
            Pick<MediaRow, 'id' | 'state' | 'kind'>
          >(
            `INSERT INTO media(id,active_edit_id,uploaded_by,kind,original_key,mime,content_sha256)
             VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,state,kind`,
            [
              mediaId,
              editId,
              actor.id,
              input.kind,
              objectKey,
              source.mime,
              fingerprint,
            ],
            sql,
          );
          await sql.query('INSERT INTO media_jobs(media_id) VALUES($1)', [
            mediaId,
          ]);
          await recordVehicleHint(sql, mediaId, vehicleConfidence);
          await this.audit.record(
            sql,
            actor.id,
            'media.active_edit.added',
            'media',
            mediaId,
            { editId },
          );
          return row!;
        },
        (sql) => this.activeEdit(actor, editId, sql),
      );
      return publicationResult(result);
    } finally {
      await original.releaseUnused();
    }
  }
  async listActiveEdit(actor: Actor, id: string) {
    const editId = parse(uuid, id);
    await this.activeEdit(actor, editId);
    const rows = await this.db.rows<AuthorMedia>(
      `SELECT m.id,m.kind,m.state,m.rotation,m.variants,m.scene,m.scene_status AS "sceneStatus",m.created_at FROM media m
       JOIN listing_active_edits e ON e.id=m.active_edit_id
       WHERE m.active_edit_id=$1 AND e.actor_id=$2 AND e.state='draft'
         AND m.active_edit_discarded_at IS NULL
       ORDER BY m.created_at,m.id`,
      [editId, actor.id],
    );
    return rows.map(({ variants, ...media }) => ({
      ...media,
      variants: Object.fromEntries(
        Object.entries(variants).map(([name, { width, height, mime }]) => [
          name,
          { width, height, mime },
        ]),
      ),
    }));
  }
  async discardActiveEditMedia(actor: Actor, id: string, mediaId: string) {
    listingSeller(actor);
    const editId = parse(uuid, id);
    const imageId = parse(uuid, mediaId);
    return this.db.transaction(async (sql) => {
      await this.activeEdit(actor, editId, sql, true);
      await sql.query(
        `UPDATE media SET active_edit_discarded_at=clock_timestamp()
         WHERE active_edit_id=$1 AND id=$2 AND active_edit_discarded_at IS NULL`,
        [editId, imageId],
      );
      return { ok: true };
    });
  }
  async activeEditContent(
    actor: Actor,
    id: string,
    mediaId: string,
    variant: string,
    res: Response,
  ) {
    const editId = parse(uuid, id);
    await this.activeEdit(actor, editId);
    return this.activeEditImage(editId, mediaId, variant, 'draft', res);
  }
  async activeEditModerationContent(
    editId: string,
    mediaId: string,
    variant: string,
    res: Response,
  ) {
    return this.activeEditImage(editId, mediaId, variant, 'pending', res);
  }
  private async activeEditImage(
    editId: string,
    mediaId: string,
    variant: string,
    state: 'draft' | 'pending',
    res: Response,
  ) {
    const [row] = await this.db.rows<MediaRow>(
      `SELECT m.* FROM media m JOIN listing_active_edits e ON e.id=m.active_edit_id
       WHERE m.active_edit_id=$1 AND m.id=$2 AND e.state=$3
         AND m.active_edit_discarded_at IS NULL`,
      [parse(uuid, editId), parse(uuid, mediaId), state],
    );
    if (!row) throw new NotFoundException();
    return this.sendImage(row, parse(variantSchema, variant), res);
  }
  async setPhotoOrder(actor: Actor, listingId: string, body: unknown) {
    listingSeller(actor);
    const { version, photoIds } = parse(photoOrderInput, body);
    return this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, listingId, sql, true);
      if (!['draft', 'paused', 'rejected'].includes(listing.status))
        throw new ConflictException('Listing must be editable');
      const photos = await this.db.rows<{
        id: string;
        manual_photo_position: number | null;
      }>(
        `SELECT m.id,m.manual_photo_position FROM media m
         WHERE m.listing_id=$1 AND m.kind='photo' AND m.state='ready' AND m.variants ? 'small'
         ORDER BY ${listingPhotoOrder} FOR UPDATE`,
        [listing.id],
        sql,
      );
      const eligible = new Set(photos.map((photo) => photo.id));
      if (
        photos.length !== photoIds.length ||
        photoIds.some((id) => !eligible.has(id))
      )
        throw new ConflictException('Список готовых фотографий изменился.');
      if (
        photos.every(
          (photo, i) =>
            photo.id === photoIds[i] && photo.manual_photo_position === i,
        )
      )
        return { version: listing.version };
      if (listing.version !== version)
        throw new ConflictException(
          'Объявление изменилось. Проверьте текущий порядок фотографий.',
        );
      await sql.query(
        `UPDATE media m SET manual_photo_position=(p.position-1)::smallint
         FROM unnest($2::uuid[]) WITH ORDINALITY AS p(id,position)
         WHERE m.listing_id=$1 AND m.id=p.id`,
        [listing.id, photoIds],
      );
      await sql.query(
        'UPDATE listings SET version=version+1,updated_at=now() WHERE id=$1',
        [listing.id],
      );
      await this.audit.history(
        sql,
        actor.id,
        listing.id,
        'listing.media.reordered',
        { version, photoIds: photos.map((photo) => photo.id) },
        { version: version + 1, photoIds },
      );
      return { version: version + 1 };
    });
  }
  async setRotation(
    actor: Actor,
    listingId: string,
    mediaId: string,
    body: unknown,
  ) {
    listingSeller(actor);
    const { version, rotation } = parse(photoRotationInput, body);
    return this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, listingId, sql, true);
      if (!['draft', 'paused', 'rejected'].includes(listing.status))
        throw new ConflictException('Listing must be editable');
      const [photo] = await this.db.rows<{ rotation: number }>(
        "SELECT rotation FROM media WHERE listing_id=$1 AND id=$2 AND kind='photo' AND state IN ('queued','processing','ready') FOR UPDATE",
        [listing.id, mediaId],
        sql,
      );
      if (!photo) throw new NotFoundException();
      if (photo.rotation === rotation) return { version: listing.version };
      if (listing.version !== version)
        throw new ConflictException('Объявление изменилось.');
      await sql.query('UPDATE media SET rotation=$2 WHERE id=$1', [
        mediaId,
        rotation,
      ]);
      await sql.query(
        'UPDATE listings SET version=version+1,updated_at=now() WHERE id=$1',
        [listing.id],
      );
      await this.audit.history(
        sql,
        actor.id,
        listing.id,
        'listing.media.rotated',
        { mediaId, rotation: photo.rotation },
        { mediaId, rotation },
      );
      return { version: version + 1 };
    });
  }
  async reclassifyReady(
    sql: Sql,
    media: Pick<MediaRow, 'id' | 'original_key'>,
    kind: MediaRow['kind'],
  ) {
    const bytes = await this.storage.get(media.original_key);
    // Keep the live rendition keys intact until the type change commits.
    const variants = await storeImageVariants(
      this.storage,
      media.id,
      bytes,
      kind,
      undefined,
      { reclassified: true },
    );
    await sql.query(
      'UPDATE media SET kind=$2,manual_photo_position=NULL,variants=$3 WHERE id=$1',
      [media.id, kind, JSON.stringify(variants)],
    );
  }
  async setKind(
    actor: Actor,
    listingId: string,
    mediaId: string,
    body: unknown,
  ) {
    listingSeller(actor);
    const { version, kind } = parse(mediaKindInput, body);
    return this.db.transaction(async (sql) => {
      const listing = await this.access.get(actor, listingId, sql, true);
      if (!['draft', 'paused', 'rejected'].includes(listing.status))
        throw new ConflictException('Listing must be editable');
      const [media] = await this.db.rows<
        Pick<MediaRow, 'id' | 'kind' | 'original_key'> & {
          content_sha256: string | null;
          ready: boolean;
          can_change_kind: boolean;
        }
      >(
        `SELECT m.id,m.kind,m.original_key,m.content_sha256,
           m.state='ready' AND m.variants ? 'small' AS ready,
           m.feed_photo_position IS NULL AND NOT EXISTS (
             SELECT 1 FROM media_jobs j WHERE j.media_id=m.id AND j.state<>'done'
           ) AS can_change_kind
         FROM media m WHERE m.listing_id=$1 AND m.id=$2 FOR UPDATE OF m`,
        [listing.id, mediaId],
        sql,
      );
      if (!media) throw new NotFoundException('Media not found');
      if (media.kind === kind) return { version: listing.version };
      if (listing.version !== version)
        throw new ConflictException('Объявление изменилось.');
      if (!media.ready || !media.can_change_kind)
        throw new ConflictException('У этого файла нельзя изменить тип.');
      const [destination] = await this.db.rows<{
        count: string;
        duplicate: boolean;
      }>(
        `SELECT count(*) AS count,coalesce(bool_or(content_sha256=$3 AND state<>'failed'),false) AS duplicate
         FROM media WHERE listing_id=$1 AND kind=$2`,
        [listing.id, kind, media.content_sha256],
        sql,
      );
      if (destination!.duplicate)
        throw new ConflictException('Этот файл уже есть в выбранной группе.');
      if (Number(destination!.count) >= activeEditMediaLimits[kind])
        throw new ConflictException(
          kind === 'photo'
            ? 'Можно добавить до 21 фотографии.'
            : 'Можно добавить до 100 планировок.',
        );
      await this.reclassifyReady(sql, media, kind);
      if (kind === 'photo')
        await sql.query(
          `WITH ranked AS (
             SELECT m.id,(row_number() OVER (ORDER BY (m.id=$2), ${listingPhotoOrder})-1)::smallint AS position
             FROM media m WHERE m.listing_id=$1 AND m.kind='photo'
           )
           UPDATE media m SET manual_photo_position=ranked.position
           FROM ranked WHERE m.id=ranked.id`,
          [listing.id, media.id],
        );
      await sql.query(
        'UPDATE listings SET version=version+1,updated_at=now() WHERE id=$1',
        [listing.id],
      );
      await this.audit.history(
        sql,
        actor.id,
        listing.id,
        'listing.media.kind_changed',
        { mediaId: media.id, kind: media.kind, version },
        { mediaId: media.id, kind, version: version + 1 },
      );
      return { version: version + 1 };
    });
  }
  async removeImage(actor: Actor, mediaId: string) {
    listingSeller(actor);
    const id = parse(uuid, mediaId);
    const cleanup = await this.db.transaction(async (sql) => {
      const [owner] = await this.db.rows<Pick<MediaRow, 'listing_id'>>(
        'SELECT listing_id FROM media WHERE id=$1',
        [id],
        sql,
      );
      if (!owner?.listing_id) throw new NotFoundException('Media not found');
      const listing = await this.access.get(actor, owner.listing_id, sql, true);
      if (!['draft', 'paused', 'rejected'].includes(listing.status))
        throw new ConflictException('Listing must be editable');
      // Same lock order as the worker: job, then media. Removing the lease
      // fences off late heartbeats, completion and retries in the same commit.
      const { rows: jobs } = await sql.query<{ attempts: number }>(
        'DELETE FROM media_jobs WHERE media_id=$1 RETURNING attempts',
        [id],
      );
      const [media] = await this.db.rows<
        MediaRow & { feed_photo_position: number | null }
      >(
        'DELETE FROM media WHERE id=$1 AND listing_id=$2 RETURNING *',
        [id, listing.id],
        sql,
      );
      if (!media) throw new NotFoundException('Media not found');
      await sql.query(
        'UPDATE listings SET version=version+1,updated_at=now() WHERE id=$1',
        [listing.id],
      );
      await this.audit.history(
        sql,
        actor.id,
        listing.id,
        'listing.media.removed',
        { mediaId: id, version: listing.version },
        { version: listing.version + 1 },
      );
      // The feed trigger already enqueues its own cleanup. For an unfinished
      // upload a PUT may still be in flight, with no keys in variants yet.
      if (media.feed_photo_position != null) return;
      if (media.state === 'queued' || media.state === 'processing') {
        const pending = new Set([
          media.original_key,
          ...variantKeys(media.id, true),
          ...variantKeys(media.id, false),
        ]);
        await sql.query(
          `INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at)
           VALUES($1,$2,clock_timestamp()+interval '15 minutes')`,
          [id, [...pending]],
        );
        return;
      }
      const keys = listingMediaObjectKeys(
        media,
        media.state === 'failed' || (jobs[0]?.attempts ?? 0) > 1
          ? 'possible'
          : 'recorded',
      );
      if (!keys.length) return;
      // Reserve immediate cleanup in the deletion transaction. The worker
      // retries after the deadline if storage or this process fails.
      const { rows } = await sql.query<PhotoCleanupClaim>(
        `INSERT INTO professional_photo_cleanup(media_id,object_keys,cleaning,available_at)
         VALUES($1,$2,true,clock_timestamp()+interval '15 minutes')
         RETURNING media_id,object_keys,available_at::text AS lease`,
        [id, keys],
      );
      return rows[0];
    });
    if (cleanup) await cleanPhotoObjects(this.db.pool, this.storage, cleanup);
    return { ok: true };
  }
  async publicAssets(sql: Sql, listingId: string) {
    const rows = await this.db.rows<
      Pick<MediaRow, 'id' | 'kind' | 'rotation' | 'variants' | 'scene'>
    >(
      `SELECT id,kind,rotation,variants,scene FROM media m WHERE listing_id=$1 AND state='ready' AND variants ? 'small'
       ORDER BY (kind='photo') DESC, ${listingPhotoOrder} LIMIT 100`,
      [listingId],
      sql,
    );
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      ...(row.kind === 'photo' &&
        row.scene &&
        photoScenes.includes(row.scene) && { scene: row.scene }),
      variants: Object.fromEntries(
        Object.entries(row.variants).map(([name, value]) => [
          name,
          {
            width: (row.rotation ?? 0) % 180 ? value.height : value.width,
            height: (row.rotation ?? 0) % 180 ? value.width : value.height,
            mime: value.mime,
            url:
              this.delivery.url(row.id, name) +
              (row.rotation ? '?rotation=' + row.rotation : ''),
          },
        ]),
      ),
    }));
  }
  async ready(sql: Sql, listingId: string, minimumPhotos: 1 | 3 = 3) {
    const [row] = await this.db.rows<{ ready: string; pending: string }>(
      "SELECT count(*) FILTER(WHERE state='ready' AND kind='photo' AND variants ? 'small') AS ready,count(*) FILTER(WHERE (state<>'ready' AND NOT (state='failed' AND kind='photo')) OR (state='ready' AND NOT (variants ? 'small'))) AS pending FROM media WHERE listing_id=$1",
      [listingId],
      sql,
    );
    if (
      Number(row!.ready) < minimumPhotos ||
      Number(row!.ready) > 21 ||
      Number(row!.pending) > 0
    )
      throw new ConflictException(
        `${minimumPhotos} to 21 ready photos and completed checks required`,
      );
  }
  async content(
    actor: Actor | undefined,
    id: string,
    variant: string,
    res: Response,
  ) {
    const [row] = await this.db.rows<MediaRow>(
      'SELECT * FROM media WHERE id=$1',
      [parse(uuid, id)],
    );
    if (!row?.listing_id) throw new NotFoundException();
    if (!(await this.access.visible(row.listing_id))) {
      if (!actor) throw new NotFoundException();
      await this.access.get(actor, row.listing_id);
    }
    return this.sendImage(row, variant, res);
  }
  private async sendImage(row: MediaRow, variant: string, res: Response) {
    const item = row.variants[variant];
    if (row.state !== 'ready' || !item) throw new NotFoundException();
    res.setHeader('Content-Type', item.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    const bytes =
      row.kind === 'photo' && !isStampedKey(row.id, item.key)
        ? await this.legacyPhotos.get(item.key, async () =>
            brandLegacyRendition(await this.storage.get(item.key), item.mime),
          )
        : await this.storage.get(item.key);
    if (row.rotation) {
      const rotation = row.rotation;
      const rotated = await this.legacyPhotos.get(
        item.key + ':rotation:' + rotation,
        async () => {
          const image = sharp(bytes).rotate(rotation);
          return item.mime === 'image/avif'
            ? image.avif().toBuffer()
            : image.toBuffer();
        },
      );
      res.send(rotated);
    } else res.send(bytes);
  }
}
@Controller('v1/media')
export class MediaController {
  constructor(private readonly media: Media) {}
  @Post() upload(
    @Req() req: Request,
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.media.upload(actor, body, key, trustedRequestIp(req));
  }
  @Get('refusals/:id')
  @Header('Cache-Control', 'private, no-store')
  readRefusals(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.media.refusals(actor, parse(uuid, id));
  }
  @Post('refusals/:id')
  noteRefusals(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.media.refusals(actor, parse(uuid, id), { add: body });
  }
  @Delete('refusals/:id/:file')
  removeRefusal(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('file') file: string,
  ) {
    return this.media.refusals(actor, parse(uuid, id), {
      remove: parse(uuid, file),
    });
  }
  @Get('listing/:id') list(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.media.list(actor, parse(uuid, id));
  }
  @Post('active-edit/:id')
  uploadActiveEdit(
    @Req() req: Request,
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.media.uploadActiveEdit(
      actor,
      id,
      body,
      key,
      trustedRequestIp(req),
    );
  }
  @Get('active-edit/:id')
  @Header('Cache-Control', 'private, no-store')
  listActiveEdit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.media.listActiveEdit(actor, id);
  }
  @Delete('active-edit/:id/:mediaId')
  discardActiveEditMedia(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ) {
    return this.media.discardActiveEditMedia(actor, id, mediaId);
  }
  @Get('active-edit/:id/:mediaId/:variant')
  activeEditContent(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
    @Param('variant') variant: string,
    @Res() res: Response,
  ) {
    return this.media.activeEditContent(actor, id, mediaId, variant, res);
  }
  @ApiOperation({
    summary: 'Set the cover and display order of ready listing photos',
  })
  @Put('listing/:id/photo-order')
  setPhotoOrder(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.media.setPhotoOrder(actor, parse(uuid, id), body);
  }
  @Put('listing/:id/photo/:photoId/rotation')
  setRotation(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Body() body: unknown,
  ) {
    return this.media.setRotation(
      actor,
      parse(uuid, id),
      parse(uuid, photoId),
      body,
    );
  }
  @ApiOperation({
    summary: 'Change a ready listing file to a photo or floor plan',
  })
  @Put('listing/:id/file/:mediaId/kind')
  setKind(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    return this.media.setKind(
      actor,
      parse(uuid, id),
      parse(uuid, mediaId),
      body,
    );
  }
  @ApiOperation({
    summary:
      'Remove a photo or floor plan and cancel pending processing on an editable listing',
  })
  @Delete(':id')
  removeImage(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.media.removeImage(actor, id);
  }
  @Public() @Get(':id/:variant') content(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('variant') variant: string,
    @Res() res: Response,
  ) {
    return this.media.content(actor, id, parse(variantSchema, variant), res);
  }
}
@Module({
  imports: [ListingAccessModule, StorageModule],
  controllers: [MediaController],
  providers: [Media, Idempotency],
  exports: [Media],
})
export class MediaModule {}
