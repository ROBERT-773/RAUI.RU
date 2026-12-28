import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { Actor, seller } from '../../common/security';
import { Database, Sql } from '../database/database';

export type PublicationQuota = {
  applies: boolean;
  limit: number | null;
  publishedObjects: number | null;
  remaining: number | null;
  monthlyRemaining: number | null;
};
export type PublicationSeller = Pick<
  Actor,
  'id' | 'role' | 'email_verified_at' | 'phone_verified_at'
> & {
  active: boolean;
  registration_approval_state: 'pending' | 'approved' | 'rejected';
};
const limit = 1;
const monthlyLimit = 3;

@Injectable()
export class PublicationQuotas {
  constructor(private readonly db: Database) {}

  // The account and both counters share a snapshot. On approval, decisionAt also
  // timestamps the listing and its immutable history entry.
  private async snapshot(
    sellerId: string,
    sql?: Sql,
    listingId: string | null = null,
    decisionAt: Date | null = null,
  ) {
    const [current] = await this.db.rows<{
      role: Actor['role'];
      active: boolean;
      registration_approval_state: PublicationSeller['registration_approval_state'];
      published_objects: string;
      already_published: boolean;
      monthly_publications: string;
    }>(
      `WITH period AS (
         SELECT date_trunc('month', COALESCE($3::timestamptz, statement_timestamp())
           AT TIME ZONE 'Europe/Moscow') AS start_local
       )
       SELECT u.role,u.active,u.registration_approval_state,
         live.published_objects,live.already_published,
         CASE WHEN u.role='owner' THEN
           (SELECT COUNT(*) FROM listing_history h
            JOIN listings historical ON historical.id=h.listing_id
            WHERE historical.seller_id=u.id
              AND h.after_data->>'status'='published'
              AND h.before_data->>'status' IS DISTINCT FROM 'published'
              AND h.created_at >= (start_local AT TIME ZONE 'Europe/Moscow')
              AND h.created_at < ((start_local + interval '1 month') AT TIME ZONE 'Europe/Moscow'))
         ELSE 0 END AS monthly_publications
       FROM users u CROSS JOIN period
       CROSS JOIN LATERAL (
         SELECT COUNT(*) AS published_objects,
                COALESCE(bool_or(id=$2::uuid),false) AS already_published
         FROM listings WHERE u.role='owner' AND seller_id=u.id AND status='published'
       ) live
       WHERE u.id=$1`,
      [sellerId, listingId, decisionAt],
      sql,
    );
    if (!current?.active) throw new UnauthorizedException();
    if (current.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    const applies = current.role === 'owner';
    const publishedObjects = Number(current.published_objects);
    const monthlyRemaining = Math.max(
      0,
      monthlyLimit - Number(current.monthly_publications),
    );
    const quota: PublicationQuota = {
      applies,
      limit: applies ? limit : null,
      publishedObjects: applies ? publishedObjects : null,
      remaining: applies
        ? Math.max(0, Math.min(limit - publishedObjects, monthlyRemaining))
        : null,
      monthlyRemaining: applies ? monthlyRemaining : null,
    };
    return { quota, alreadyPublished: current.already_published };
  }

  async own(actor: Actor): Promise<PublicationQuota> {
    return (await this.snapshot(actor.id)).quota;
  }

  async assertCanCreate(sql: Sql, sellerId: string): Promise<void> {
    const current = await this.lockSeller(sql, sellerId);
    await this.assertCapacity(sql, current, null, null);
  }

  async lockSeller(sql: Sql, sellerId: string): Promise<PublicationSeller> {
    // Acquire before any property/listing/case locks. NO KEY UPDATE remains
    // compatible with audit/history/idempotency foreign-key KEY SHARE locks.
    const [current] = await this.db.rows<PublicationSeller>(
      `SELECT id,role,active,email_verified_at,phone_verified_at,registration_approval_state
       FROM users WHERE id=$1 FOR NO KEY UPDATE`,
      [sellerId],
      sql,
    );
    if (!current?.active) throw new ConflictException('Seller inactive');
    if (current.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    seller({ ...current, session_id: '' });
    return current;
  }

  async assertCapacity(
    sql: Sql,
    current: PublicationSeller,
    listingId: string | null,
    decisionAt: Date | null,
  ): Promise<void> {
    if (current.role !== 'owner') return;
    const { quota, alreadyPublished } = await this.snapshot(
      current.id,
      sql,
      listingId,
      decisionAt,
    );
    if (alreadyPublished) return;
    if (quota.monthlyRemaining === 0)
      throw new ConflictException({
        statusCode: 409,
        code: 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
        message:
          'Достигнут лимит в три публикации за календарный месяц. Новая публикация доступна со следующего месяца.',
      });
    if (quota.remaining === 0)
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
