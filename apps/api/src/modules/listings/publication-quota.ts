import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import {
  Actor,
  listingContactReadySql,
  listingSeller,
  seller,
} from '../../common/security';
import { Database, Sql } from '../database/database';

export type PublicationQuota = {
  applies: boolean;
  limit: number | null;
  publishedObjects: number | null;
  remaining: number | null;
  monthly: {
    limit: number;
    used: number;
    remaining: number;
    resetsAt: string;
  } | null;
};
export type PublicationSeller = Pick<
  Actor,
  | 'id'
  | 'role'
  | 'email_verified_at'
  | 'phone_verified_at'
  | 'listing_contact_ready'
> & {
  active: boolean;
  registration_approval_state: 'pending' | 'approved' | 'rejected';
};
const limit = 1;
const monthlyLimit = 3;

function monthlyUsage(at: 'statement_timestamp()' | '$3::timestamptz') {
  const month = `date_trunc('month', ${at} AT TIME ZONE 'Europe/Moscow')`;
  const resetsAt = `((${month} + interval '1 month') AT TIME ZONE 'Europe/Moscow')`;
  const count = `(SELECT COUNT(*) FROM listing_history h
    JOIN listings historical ON historical.id=h.listing_id
    WHERE historical.seller_id=$1
      AND h.after_data->>'status'='published'
      AND h.before_data->>'status' IS DISTINCT FROM 'published'
      AND h.created_at >= (${month} AT TIME ZONE 'Europe/Moscow')
      AND h.created_at < ${resetsAt})`;
  return { count, resetsAt };
}

@Injectable()
export class PublicationQuotas {
  constructor(private readonly db: Database) {}

  async own(actor: Actor): Promise<PublicationQuota> {
    // Account eligibility and the informational count share one fresh snapshot.
    const month = monthlyUsage('statement_timestamp()');
    const [current] = await this.db.rows<
      PublicationSeller & {
        published_objects: string | null;
        monthly_publications: string | null;
        resets_at: Date;
      }
    >(
      `SELECT u.id,u.role,u.active,u.registration_approval_state,
        CASE WHEN u.role='owner' THEN
          (SELECT COUNT(*) FROM listings l
           WHERE l.seller_id=u.id AND l.status='published'
             AND listing_publication_expires_at(l.published_at) > statement_timestamp())
        ELSE NULL END AS published_objects,
        CASE WHEN u.role='owner' THEN ${month.count} END AS monthly_publications,
        ${month.resetsAt} AS resets_at
       FROM users u WHERE u.id=$1`,
      [actor.id],
    );
    if (!current?.active) throw new UnauthorizedException();
    if (current.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    if (current.role !== 'owner')
      return {
        applies: false,
        limit: null,
        publishedObjects: null,
        remaining: null,
        monthly: null,
      };
    const publishedObjects = Number(current.published_objects);
    const used = Number(current.monthly_publications);
    return {
      applies: true,
      limit,
      publishedObjects,
      remaining: Math.max(
        0,
        Math.min(limit - publishedObjects, monthlyLimit - used),
      ),
      monthly: {
        limit: monthlyLimit,
        used,
        remaining: Math.max(0, monthlyLimit - used),
        resetsAt: current.resets_at.toISOString(),
      },
    };
  }

  // Run only for new idempotency keys. A successful retry must return the
  // original result even if the owner has used their quota since then.
  async assertCanCreate(sql: Sql, sellerId: string) {
    const current = await this.lockSeller(sql, sellerId, true);
    await this.assertCapacity(sql, current, null, null);
  }

  async lockSeller(
    sql: Sql,
    sellerId: string,
    manual = false,
  ): Promise<PublicationSeller> {
    // Acquire before any property/listing/case locks. NO KEY UPDATE remains
    // compatible with audit/history/idempotency foreign-key KEY SHARE locks.
    const [current] = await this.db.rows<PublicationSeller>(
      `SELECT u.id,u.role,u.active,u.email_verified_at,u.phone_verified_at,u.registration_approval_state,
              ${listingContactReadySql} AS listing_contact_ready
       FROM users u WHERE u.id=$1 FOR NO KEY UPDATE OF u`,
      [sellerId],
      sql,
    );
    if (!current?.active) throw new ConflictException('Seller inactive');
    if (current.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    const actor = { ...current, session_id: '' };
    if (manual) listingSeller(actor);
    else seller(actor);
    return current;
  }

  async assertCapacity(
    sql: Sql,
    current: PublicationSeller,
    listingId: string | null,
    decisionAt: Date | null,
  ): Promise<void> {
    if (current.role !== 'owner') return;
    const at =
      decisionAt === null ? 'statement_timestamp()' : '$3::timestamptz';
    const [count] = await this.db.rows<{
      published_objects: string;
      already_published: boolean;
      monthly_publications: string;
    }>(
      `SELECT COUNT(*) AS published_objects,
        COALESCE(bool_or(id=$2::uuid),false) AS already_published,
        ${monthlyUsage(at).count} AS monthly_publications
       FROM listings WHERE seller_id=$1 AND status='published'
         AND listing_publication_expires_at(published_at) > ${at}`,
      decisionAt === null
        ? [current.id, listingId]
        : [current.id, listingId, decisionAt],
      sql,
    );
    if (count!.already_published) return;
    if (Number(count!.monthly_publications) >= monthlyLimit)
      throw new ConflictException({
        statusCode: 409,
        code: 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
        message: 'Достигнут лимит: три публикации в календарный месяц.',
      });
    if (Number(count!.published_objects) >= limit)
      throw new ConflictException({
        statusCode: 409,
        code: 'OWNER_PUBLICATION_QUOTA_EXCEEDED',
        message:
          'Разрешено одно активное объявление. Приостановите действующее объявление перед новой публикацией.',
      });
  }
}

@Module({ providers: [PublicationQuotas], exports: [PublicationQuotas] })
export class PublicationQuotaModule {}
