import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { uuid } from '../../common/security';
import type { Sql } from '../database/database';
import { retireListingMedia } from '../media/active-edit-storage';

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
      Object.keys(rotations ?? {}).every((id) => photoIds.includes(id))
    );
  }, 'Media selections must be unique and only selected photos can be rotated');
export type ActiveEditMedia = z.infer<typeof activeEditMediaSchema>;

type EditAsset = {
  id: string;
  kind: 'photo' | 'floor_plan';
  listed: boolean;
  ready: boolean;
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
    `SELECT id,kind,listing_id IS NOT NULL AS listed,
            state='ready' AND variants ? 'small' AS ready
     FROM media WHERE listing_id=$1 OR (active_edit_id=$2 AND active_edit_discarded_at IS NULL)
     ORDER BY id FOR UPDATE`,
    [listingId, revisionId],
  );
  const floorPlanIds =
    selection.floorPlanIds ??
    rows
      .filter((row) => row.listed && row.kind === 'floor_plan')
      .map((row) => row.id);
  const matches = (id: string, kind: EditAsset['kind']) =>
    rows.some((row) => row.id === id && row.kind === kind && row.ready);
  if (
    !selection.photoIds.every((id) => matches(id, 'photo')) ||
    !floorPlanIds.every((id) => matches(id, 'floor_plan'))
  )
    throw new ConflictException(
      'Состав готовых фотографий изменился. Обновите редактор.',
    );
  const retained = new Set([...selection.photoIds, ...floorPlanIds]);
  const removed = rows
    .filter((row) => row.listed && !retained.has(row.id))
    .map((row) => row.id);
  return { floorPlanIds, removed };
}

export async function applyActiveEditMedia(
  sql: Sql,
  listingId: string,
  revisionId: string,
  selection: ActiveEditMedia,
  minimumPhotos: 1 | 5,
) {
  const { floorPlanIds, removed } = await validateActiveEditMedia(
    sql,
    listingId,
    revisionId,
    selection,
    minimumPhotos,
  );
  await sql.query(
    `UPDATE media m SET listing_id=$1,active_edit_id=NULL,
       manual_photo_position=(p.position-1)::smallint,
       rotation=coalesce(($4::jsonb->>m.id::text)::smallint,m.rotation)
     FROM unnest($3::uuid[]) WITH ORDINALITY AS p(id,position)
     WHERE m.id=p.id AND (m.listing_id=$1 OR m.active_edit_id=$2)`,
    [
      listingId,
      revisionId,
      selection.photoIds,
      JSON.stringify(selection.rotations ?? {}),
    ],
  );
  await sql.query(
    'UPDATE media SET listing_id=$1,active_edit_id=NULL WHERE active_edit_id=$2 AND id=ANY($3::uuid[])',
    [listingId, revisionId, floorPlanIds],
  );
  await retireListingMedia(sql, listingId, removed);
}
