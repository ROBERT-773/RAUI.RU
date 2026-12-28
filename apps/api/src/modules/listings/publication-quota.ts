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

  // Reads and locked writes use the same snapshot and Moscow calendar boundaries.
  private async snapshot(id: string, sql?: Sql) {
    const [current] = await this.db.rows<{
      role: Actor['role'];
      active: boolean;
      registration_approval_state: 'pending' | 'approved' | 'rejected';
      decision_at: Date;
      active_count: number;
      monthly_count: number;
    }>(
      `WITH period AS (
         SELECT date_trunc('month', statement_timestamp() AT TIME ZONE 'Europe/Moscow') AS start_local
       )
       SELECT u.role,u.active,u.registration_approval_state,statement_timestamp() AS decision_at,
         CASE WHEN u.role='owner' THEN
           (SELECT count(*)::int FROM listings WHERE seller_id=u.id AND status='published')
         ELSE 0 END AS active_count,
         CASE WHEN u.role='owner' THEN
          (SELECT count(*)::int FROM listing_history h
          JOIN listings l ON l.id=h.listing_id
          WHERE l.seller_id=u.id
          AND h.after_data->>'status'='published'
          AND h.before_data->>'status' IS DISTINCT FROM 'published'
          AND h.created_at >= (start_local AT TIME ZONE 'Europe/Moscow')
          AND h.created_at < ((start_local+interval '1 month') AT TIME ZONE 'Europe/Moscow')
          )
         ELSE 0 END AS monthly_count
       FROM users u CROSS JOIN period WHERE u.id=$1`,
      [id],
      sql,
    );
    if (!current?.active) throw new UnauthorizedException();
    if (current.registration_approval_state !== 'approved')
      throw new ForbiddenException('Approved registration required');
    const applies = current.role === 'owner';
    const monthlyRemaining = Math.max(0, monthlyLimit - current.monthly_count);
    const quota: PublicationQuota = {
      applies,
      limit: applies ? limit : null,
      publishedObjects: applies ? current.active_count : null,
      remaining: applies
        ? Math.max(0, Math.min(limit - current.active_count, monthlyRemaining))
        : null,
      monthlyRemaining: applies ? monthlyRemaining : null,
    };
    return { quota, decisionAt: current.decision_at };
  }

  // Called under lockSeller. Use the same instant for counting and recording the publication.
  async assertCapacity(sql: Sql, current: Actor): Promise<Date | undefined> {
    if (current.role !== 'owner') return;
    const { quota, decisionAt } = await this.snapshot(current.id, sql);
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
    return decisionAt;
  }

  async own(actor: Actor): Promise<PublicationQuota> {
    return (await this.snapshot(actor.id)).quota;
  }
}

@Module({ providers: [PublicationQuotas], exports: [PublicationQuotas] })
export class PublicationQuotaModule {}
