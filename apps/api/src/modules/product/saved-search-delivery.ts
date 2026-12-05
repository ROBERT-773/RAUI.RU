import { z } from 'zod';
import { uuid } from '../../common/security';
import type { Database, Sql } from '../database/database';
import { listingPhotoOrder } from '../media/photo-order';

export const savedSearchSubscriptionInput = z
  .object({
    enabled: z.boolean(),
    version: z.number().int().positive().max(2147483647),
  })
  .strict();

export const savedSearchEmailKind = 'subscription.saved_search.new_listings';

export const savedSearchDeliveryPayload = z
  .object({
    searchId: uuid,
    generation: z.number().int().positive().max(2147483647),
    listings: z
      .array(
        z
          .object({
            id: uuid,
            version: z.number().int().positive().max(2147483647),
          })
          .strict(),
      )
      .min(1)
      .max(50)
      .refine(
        (listings) =>
          new Set(listings.map(({ id }) => id)).size === listings.length,
      ),
  })
  .strict();

export async function lockSavedSearchEmail(
  db: Database,
  sql: Sql,
  userId: string,
  raw: unknown,
) {
  const parsed = savedSearchDeliveryPayload.safeParse(raw);
  if (!parsed.success) return null;
  const { searchId, generation, listings: expected } = parsed.data;
  // Share the subscription lock with the disable, edit and delete paths.
  const [saved] = await db.rows<{
    name: string;
    subscription_since: string;
  }>(
    `SELECT name,subscription_since::text AS subscription_since
     FROM saved_searches WHERE id=$1 AND user_id=$2
     AND subscription_generation=$3 AND subscription_enabled FOR UPDATE`,
    [searchId, userId, generation],
    sql,
  );
  return saved ? { saved, expected } : null;
}

export async function savedSearchEmailContent(
  db: Database,
  sql: Sql,
  {
    saved,
    expected,
  }: NonNullable<Awaited<ReturnType<typeof lockSavedSearchEmail>>>,
) {
  const listings = await db.rows<{
    id: string;
    title: string;
    photo_id: string;
  }>(
    `SELECT v.id,v.title,photo.id AS photo_id FROM public_search_listings v
     JOIN saved_search_publications p ON p.listing_id=v.id
     JOIN listings l ON l.id=v.id
     JOIN unnest($1::uuid[],$2::integer[]) wanted(id,version)
       ON wanted.id=l.id AND wanted.version=l.version
     JOIN LATERAL (
       SELECT m.id FROM media m
       WHERE m.listing_id=v.id AND m.kind='photo' AND m.state='ready'
         AND jsonb_typeof(m.variants->'small'->'key')='string'
         AND btrim(m.variants->'small'->>'key')<>''
         AND m.variants->'small'->>'mime' IN ('image/webp','image/jpeg','image/png','image/avif')
       ORDER BY ${listingPhotoOrder} LIMIT 1
     ) photo ON true
     WHERE p.published_at>$3
     ORDER BY array_position($1::uuid[],v.id)`,
    [
      expected.map(({ id }) => id),
      expected.map(({ version }) => version),
      saved.subscription_since,
    ],
    sql,
  );
  if (!listings.length) return null;
  return {
    heading: 'Новые объявления по сохранённому поиску',
    title: saved.name,
    paragraphs: [
      'Найдены новые объявления, которые подходят под ваши условия.',
    ],
    secondary: {
      label: 'Управлять подпиской',
      path: '/account?tab=saved',
    },
    items: listings.map((row) => ({
      label: row.title,
      path: `/listings/${row.id}`,
      imagePath: `/api/v1/media/${row.photo_id}/small`,
      actionLabel: 'Посмотреть подробнее',
    })),
  };
}
