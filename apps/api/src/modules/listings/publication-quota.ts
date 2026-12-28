import {
  ForbiddenException,
  Injectable,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { Actor } from '../../common/security';
import { Database } from '../database/database';

export type PublicationQuota = {
  applies: boolean;
  limit: number | null;
  publishedObjects: number | null;
  remaining: number | null;
};
const limit = 1;

@Injectable()
export class PublicationQuotas {
  constructor(private readonly db: Database) {}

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
