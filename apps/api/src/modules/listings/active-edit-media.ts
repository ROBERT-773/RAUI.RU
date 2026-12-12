import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { uuid } from '../../common/security';
import type { Sql } from '../database/database';
import { retireListingMedia } from '../media/active-edit-storage';
import type { Media } from '../media/media';

const rotation = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export const activeEditMediaLimits = { photo: 21, floor_plan: 100 } as const;
export const activeEditMediaSchema = z
  .object({
    photoIds: z.array(uuid).max(activeEditMediaLimits.photo),
    floorPlanIds: z
      .array(uuid)
      .max(activeEditMediaLimits.floor_plan)
      .optional(),
    rotations: z.record(uuid, rotation).optional(),
  })
  .strict()
  .refine(({ photoIds, floorPlanIds, rotations }) => {
    const ids = [...photoIds, ...(floorPlanIds ?? [])];
    return (
      new Set(ids).size === ids.length &&
      Object.keys(rotations ?? {}).every((id) => ids.includes(id))
    );
  }, 'Media selections must be unique and only selected files can be rotated');
export type ActiveEditMedia = z.infer<typeof activeEditMediaSchema>;

type EditAsset = {
  id: string;
  kind: 'photo' | 'floor_plan';
  original_key: string;
  content_sha256: string | null;
  listed: boolean;
  ready: boolean;
  can_change_kind: boolean;
};

export async function validateActiveEditMedia(
  sql: Sql,
  listingId: string,
  revisionId: string,
  selection: ActiveEditMedia,
  minimumPhotos: 1 | 5,
) {
  if (selection.photoIds.length < minimumPhotos)
    throw new BadRequestException(
      `Нужно от ${minimumPhotos} до 21 фотографии.`,
    );
  const { rows } = await sql.query<EditAsset>(
    `SELECT m.id,m.kind,m.original_key,m.content_sha256,m.listing_id IS NOT NULL AS listed,
            m.state='ready' AND m.variants ? 'small' AS ready,
            m.feed_photo_position IS NULL AND NOT EXISTS (
              SELECT 1 FROM media_jobs j WHERE j.media_id=m.id AND j.state<>'done'
            ) AS can_change_kind
     FROM media m WHERE m.listing_id=$1 OR (m.active_edit_id=$2 AND m.active_edit_discarded_at IS NULL)
     ORDER BY m.id FOR UPDATE OF m`,
    [listingId, revisionId],
  );
  const floorPlanIds =
    selection.floorPlanIds ??
    rows
      .filter(
        (row) =>
          row.listed &&
          row.kind === 'floor_plan' &&
          !selection.photoIds.includes(row.id),
      )
      .map((row) => row.id);
  const assets = new Map(rows.map((row) => [row.id, row]));
  const kindChanges: { asset: EditAsset; kind: EditAsset['kind'] }[] = [];
  for (const { id, kind } of [
    ...selection.photoIds.map((id) => ({ id, kind: 'photo' as const })),
    ...floorPlanIds.map((id) => ({ id, kind: 'floor_plan' as const })),
  ]) {
    const asset = assets.get(id);
    if (!asset?.ready)
      throw new ConflictException(
        'Состав готовых фотографий изменился. Обновите редактор.',
      );
    if (asset.kind === kind) continue;
    if (!asset.can_change_kind)
      throw new ConflictException('У этого файла нельзя изменить тип.');
    const sameKindIds = kind === 'photo' ? selection.photoIds : floorPlanIds;
    if (
      asset.content_sha256 &&
      sameKindIds.some(
        (id) =>
          id !== asset.id &&
          assets.get(id)?.content_sha256 === asset.content_sha256,
      )
    )
      throw new ConflictException('Этот файл уже есть в выбранной группе.');
    kindChanges.push({ asset, kind });
  }
  const retained = new Set([...selection.photoIds, ...floorPlanIds]);
  const removed = rows
    .filter((row) => row.listed && !retained.has(row.id))
    .map((row) => row.id);
  return { floorPlanIds, removed, kindChanges };
}

export async function applyActiveEditMedia(
  sql: Sql,
  listingId: string,
  revisionId: string,
  selection: ActiveEditMedia,
  minimumPhotos: 1 | 5,
  media: Pick<Media, 'reclassifyReady'>,
) {
  const { floorPlanIds, removed, kindChanges } = await validateActiveEditMedia(
    sql,
    listingId,
    revisionId,
    selection,
    minimumPhotos,
  );
  for (const { asset, kind } of kindChanges)
    await media.reclassifyReady(sql, asset, kind);
  const rotations = JSON.stringify(selection.rotations ?? {});
  await sql.query(
    `UPDATE media m SET listing_id=$1,active_edit_id=NULL,
       manual_photo_position=(p.position-1)::smallint,
       rotation=coalesce(($4::jsonb->>m.id::text)::smallint,m.rotation)
     FROM unnest($3::uuid[]) WITH ORDINALITY AS p(id,position)
     WHERE m.id=p.id AND (m.listing_id=$1 OR m.active_edit_id=$2)`,
    [listingId, revisionId, selection.photoIds, rotations],
  );
  await sql.query(
    `UPDATE media m SET listing_id=$1,active_edit_id=NULL,
       rotation=coalesce(($4::jsonb->>m.id::text)::smallint,m.rotation)
     WHERE m.id=ANY($3::uuid[])
       AND (m.active_edit_id=$2 OR (m.listing_id=$1 AND $4::jsonb ? m.id::text))`,
    [listingId, revisionId, floorPlanIds, rotations],
  );
  await retireListingMedia(sql, listingId, removed);
}
