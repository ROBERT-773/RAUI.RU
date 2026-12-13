import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';
import { enqueueImmediateListingNotifications } from '../product/subscription-outbox';
import { publicSellerEligibility } from './access';

/** Use the caller's transaction so history, search work and subscriptions commit together. */
export async function expireListingIfDue(sql: Sql, id: string, audit: Audit) {
  const {
    rows: [listing],
  } = await sql.query<{
    version: number;
    expired_at: Date;
    eligible_seller: boolean;
  }>(
    `UPDATE listings l SET status='paused',version=l.version+1,updated_at=statement_timestamp()
     FROM users u WHERE l.id=$1 AND l.seller_id=u.id AND l.status='published'
       AND listing_publication_expires_at(l.published_at) <= statement_timestamp()
     RETURNING l.version,listing_publication_expires_at(l.published_at) AS expired_at,
       (${publicSellerEligibility}) AS eligible_seller`,
    [id],
  );
  if (!listing) return false;
  await audit.history(
    sql,
    null,
    id,
    'listing.publication.expired',
    { status: 'published', version: listing.version - 1 },
    {
      status: 'paused',
      version: listing.version,
      expiredAt: listing.expired_at,
    },
  );
  if (listing.eligible_seller) {
    await enqueueImmediateListingNotifications(sql, {
      listingId: id,
      version: listing.version,
      publicBefore: true,
      publicAfter: false,
      previousPrice: '',
      price: '',
    });
  }
  return true;
}

export async function expirePublications(db: Database, audit: Audit) {
  return db.transaction(async (sql) => {
    const { rows } = await sql.query<{ id: string }>(
      `SELECT id FROM listings WHERE status='published'
         AND listing_publication_expires_at(published_at) <= statement_timestamp()
       ORDER BY listing_publication_expires_at(published_at),id
       LIMIT 50 FOR UPDATE SKIP LOCKED`,
    );
    for (const { id } of rows) await expireListingIfDue(sql, id, audit);
    return rows.length;
  });
}
