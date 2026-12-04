import { ConflictException } from '@nestjs/common';
import type { Sql } from '../database/database';

export const listingDraftLimit = 10;

export async function requireFreeListingDraftSlot(sql: Sql, sellerId: string) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    'raui:listing-drafts:' + sellerId,
  ]);
  const {
    rows: [result],
  } = await sql.query<{ count: number }>(
    `SELECT (
       (SELECT count(*) FROM listing_form_drafts WHERE owner_id=$1 AND listing_id IS NULL) +
       (SELECT count(*) FROM listings WHERE seller_id=$1 AND status='draft' AND deleted_at IS NULL)
     )::int AS count`,
    [sellerId],
  );
  if (result!.count >= listingDraftLimit)
    throw new ConflictException({
      code: 'LISTING_DRAFT_LIMIT_EXCEEDED',
      limit: listingDraftLimit,
    });
}
