import { z } from 'zod';
import { uuid } from '../../common/security';

// Unranked photos retain the ordering used by existing uploads and XML feeds.
export const listingPhotoOrder =
  'm.manual_photo_position NULLS LAST, m.feed_photo_position NULLS LAST, ' +
  'COALESCE(m.upload_batch_at, m.created_at), m.upload_batch_position NULLS LAST, m.created_at, m.id';

export const photoOrderInput = z
  .object({
    version: z.number().int().positive().max(2147483647),
    photoIds: z
      .array(uuid)
      .min(1)
      .max(21)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
