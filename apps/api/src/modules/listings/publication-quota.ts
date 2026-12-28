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
};
const limit = 1;
const monthlyLimit = 3;

@Injectable()
export class PublicationQuotas {
  constructor(private readonly db: Database) {}

  // Lock before the property and listing. A following statement under READ COMMITTED
  // sees the previous approval, even if this transaction had to wait for it.
  async lockSeller(sql: Sql, id: string): Promise<Actor> {
    const [row] = await this.db.rows<
      Omit<Actor, 'session_id'> & {
        registration_approval_state: string;
      }
    >(
      `SELECT id,role,email_verified_at,phone_verified_at,registration_approval_state
       FROM users WHERE id=$1 AND active FOR NO KEY UPDATE`,
      [id],
      sql,
    );
    if (!row) throw new ConflictException('Seller inactive');
    if (row.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    const actor = { ...row, session_id: '' };
    seller(actor);
    return actor;
  }

  async assertCanCreate(sql: Sql, sellerId: string) {
    const current = await this.lockSeller(sql, sellerId);
    await this.assertCapacity(sql, current);
  }

  // Called under lockSeller. Use one clock for the month bounds and the publication record.
  async assertCapacity(sql: Sql, current: Actor): Promise<Date | undefined> {
    if (current.role !== 'owner') return;
    const [counts] = await this.db.rows<{
      decision_at: Date;
      active_count: number;
      monthly_count: number;
    }>(
      `WITH period AS (
         SELECT date_trunc('month', statement_timestamp() AT TIME ZONE 'Europe/Moscow') AS start_local
       )
       SELECT statement_timestamp() AS decision_at,
         (SELECT count(*)::int FROM listings WHERE seller_id=$1 AND status='published') AS active_count,
         (SELECT count(*)::int FROM listing_history h
          JOIN listings l ON l.id=h.listing_id
          WHERE l.seller_id=$1
          AND h.after_data->>'status'='published'
          AND h.before_data->>'status' IS DISTINCT FROM 'published'
          AND h.created_at >= (start_local AT TIME ZONE 'Europe/Moscow')
          AND h.created_at < ((start_local+interval '1 month') AT TIME ZONE 'Europe/Moscow')
         ) AS monthly_count
       FROM period`,
      [current.id],
      sql,
    );
    if (counts!.active_count >= limit)
      throw new ConflictException({
        statusCode: 409,
        code: 'OWNER_PUBLICATION_QUOTA_EXCEEDED',
        message:
          'Разрешено одно активное объявление. Приостановите действующее объявление перед новой публикацией.',
      });
    if (counts!.monthly_count >= monthlyLimit)
      throw new ConflictException({
        statusCode: 409,
        code: 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
        message:
          'Достигнут лимит в три публикации за календарный месяц. Новая публикация доступна со следующего месяца.',
      });
    return counts!.decision_at;
  }

  async own(actor: Actor): Promise<PublicationQuota> {
    // Account eligibility and the informational count share one fresh snapshot.
    const [current] = await this.db.rows<{
      role: Actor['role'];
      active: boolean;
      registration_approval_state: 'pending' | 'approved' | 'rejected';
      published_objects: string | null;
    }>(
      `SELECT u.role,u.active,u.registration_approval_state,
        CASE WHEN u.role='owner' THEN
          (SELECT COUNT(*) FROM listings l
           WHERE l.seller_id=u.id AND l.status='published')
        ELSE NULL END AS published_objects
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
      };
    const publishedObjects = Number(current.published_objects);
    return {
      applies: true,
      limit,
      publishedObjects,
      remaining: Math.max(0, limit - publishedObjects),
    };
  }
}

@Module({ providers: [PublicationQuotas], exports: [PublicationQuotas] })
export class PublicationQuotaModule {}
