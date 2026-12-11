import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  Public,
  StaffPermissionOnly,
  parse,
  uuid,
} from '../../common/security';
import { loadConfig } from '../../config';
import { Audit } from '../audit/audit';
import { Database } from '../database/database';
import { visibleProfessionals } from './public-profile-visibility';

const pageInput = z
  .string()
  .regex(/^[1-9][0-9]{0,8}$/)
  .transform(Number)
  .default(1);
const publicText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\0'));
export const professionalReviewInput = z
  .object({
    rating: z.number().int().min(1).max(5),
    text: publicText(2000),
    authorName: publicText(80).optional(),
  })
  .strict();
export const professionalReviewDecision = z
  .object({ decision: z.enum(['approve', 'reject']) })
  .strict();

export function professionalRating(profileId: 'p.id' | 'profile.id') {
  return `SELECT round(avg(v.rating),1)::float8 AS rating,count(*)::int AS "reviewCount"
          FROM professional_reviews v WHERE v.profile_id=${profileId} AND v.state='approved'`;
}
export function publicProfessionalRating(profile: 'p' | 'profile') {
  // This version of the public interface calls this count "Отзывы".
  return `SELECT CASE WHEN ${profile}.show_rating THEN round(avg(v.rating),1)::float8 END AS rating,
          count(*) FILTER (WHERE v.body<>'')::int AS "reviewCount"
          FROM professional_reviews v WHERE v.profile_id=${profile}.id AND v.state='approved'`;
}

const reviewFields = `v.id,v.rating,v.body AS text,v.author_name AS "authorName",v.created_at AS "createdAt"`;
const affiliated = `(p.agent_id IS NOT DISTINCT FROM $2::uuid OR EXISTS(
  SELECT 1 FROM memberships m WHERE m.organization_id=p.agency_id AND m.user_id=$2 AND m.active))`;

@Injectable()
export class ProfessionalReviews {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
  ) {}

  async list(id: string, after: unknown) {
    const page = parse(pageInput, after);
    const [result] = await this.db.rows<{
      items: unknown[];
      rating: number | null;
      reviewCount: number;
    }>(
      `WITH profile AS (SELECT p.id,p.show_rating ${visibleProfessionals} AND p.id=$1 LIMIT 1)
       SELECT summary.*,COALESCE((SELECT jsonb_agg(row ORDER BY row."createdAt" DESC,row.id DESC)
         FROM (SELECT ${reviewFields} FROM professional_reviews v
           WHERE v.profile_id=profile.id AND v.state='approved' AND v.body<>''
           ORDER BY v.created_at DESC,v.id DESC LIMIT 10 OFFSET $2) AS row), '[]'::jsonb) AS items
       FROM profile CROSS JOIN LATERAL (${publicProfessionalRating('profile')}) summary`,
      [parse(uuid, id), (page - 1) * 10],
    );
    if (!result) throw new NotFoundException();
    return { ...result, page, hasMore: page * 10 < result.reviewCount };
  }

  async submit(actor: Actor, id: string, body: unknown) {
    const profileId = parse(uuid, id);
    const {
      rating,
      text,
      authorName = 'Пользователь RAUI',
    } = parse(professionalReviewInput, body);
    return this.db.transaction(async (sql) => {
      const [profile] = await this.db.rows<{ affiliated: boolean }>(
        `SELECT ${affiliated} AS affiliated ${visibleProfessionals}
         AND p.id=$1 LIMIT 1 FOR SHARE OF p`,
        [profileId, actor.id],
        sql,
      );
      if (!profile) throw new NotFoundException();
      if (profile.affiliated)
        throw new ForbiddenException(
          'Нельзя оставить отзыв о своём профиле или агентстве',
        );
      const [added] = await this.db.rows<{ id: string; state: string }>(
        `INSERT INTO professional_reviews(profile_id,author_id,author_name,rating,body) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(profile_id,author_id) DO NOTHING RETURNING id,state`,
        [profileId, actor.id, authorName, rating, text],
        sql,
      );
      if (added) return added;
      const [original] = await this.db.rows<{ id: string; state: string }>(
        `SELECT id,state FROM professional_reviews WHERE profile_id=$1 AND author_id=$2 AND author_name=$3
         AND rating=$4 AND body=$5`,
        [profileId, actor.id, authorName, rating, text],
        sql,
      );
      if (!original)
        throw new ConflictException('Вы уже оставили отзыв об этом профиле');
      return original;
    });
  }

  async pending(after: unknown) {
    const page = parse(pageInput, after);
    const rows = await this.db.rows(
      `SELECT ${reviewFields},p.id AS "profileId",p.display_name AS "profileName"
       FROM professional_reviews v JOIN public_professional_profiles p ON p.id=v.profile_id
       WHERE v.state='pending' ORDER BY v.created_at,v.id LIMIT 26 OFFSET $1`,
      [(page - 1) * 25],
    );
    return { items: rows.slice(0, 25), page, hasMore: rows.length > 25 };
  }

  async decide(actor: Actor, id: string, body: unknown) {
    const reviewId = parse(uuid, id);
    const { decision } = parse(professionalReviewDecision, body);
    const state = decision === 'approve' ? 'approved' : 'rejected';
    return this.db.transaction(async (sql) => {
      const [review] = await this.db.rows<{
        state: string;
        interested: boolean;
      }>(
        `SELECT v.state,(v.author_id=$2 OR ${affiliated}) AS interested
         FROM professional_reviews v JOIN public_professional_profiles p ON p.id=v.profile_id
         WHERE v.id=$1 FOR UPDATE OF v`,
        [reviewId, actor.id],
        sql,
      );
      if (!review) throw new NotFoundException();
      if (review.interested)
        throw new ForbiddenException(
          'Нельзя модерировать связанный с вами отзыв',
        );
      // The original request may have waited for another moderator's row lock.
      const [authorized] = await this.db.rows(
        `SELECT 1 FROM users u JOIN sessions s ON s.user_id=u.id
         WHERE u.id=$1 AND s.id=$2 AND u.active AND u.registration_approval_state='approved'
           AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
           AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
           AND (u.role='admin' OR EXISTS(SELECT 1 FROM staff_permission_grants g WHERE g.user_id=u.id
             AND g.permission='moderation.decide' FOR SHARE))
           AND (NOT $3::boolean OR (s.staff_assured_until>clock_timestamp() AND EXISTS(
             SELECT 1 FROM staff_totp_factors f WHERE f.id=s.staff_totp_factor_id AND f.user_id=u.id
             AND f.activated_at IS NOT NULL)))
         FOR SHARE OF u,s`,
        [
          actor.id,
          actor.session_id,
          loadConfig().STAFF_TOTP_REQUIRED === 'true',
        ],
        sql,
      );
      if (!authorized) throw new ForbiddenException();
      if (review.state === state) return { id: reviewId, state };
      if (review.state !== 'pending')
        throw new ConflictException('Отзыв уже рассмотрен');
      await sql.query(
        `UPDATE professional_reviews SET state=$2,decided_by=$3,decided_at=statement_timestamp()
        WHERE id=$1`,
        [reviewId, state, actor.id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'professional.review.decided',
        'professional_review',
        reviewId,
        { state },
      );
      return { id: reviewId, state };
    });
  }
}

@Controller('v1')
export class ProfessionalReviewsController {
  constructor(private readonly reviews: ProfessionalReviews) {}

  @Public()
  @Get('search/professionals/:id/reviews')
  list(@Param('id') id: string, @Query('page') page: unknown) {
    return this.reviews.list(id, page);
  }

  @Post('search/professionals/:id/reviews')
  submit(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.reviews.submit(actor, id, body);
  }

  @StaffPermissionOnly('moderation.read')
  @Header('Cache-Control', 'private, no-store')
  @Get('admin/professional-reviews')
  pending(@Query('page') page: unknown) {
    return this.reviews.pending(page);
  }

  @StaffPermissionOnly('moderation.decide')
  @HttpCode(200)
  @Post('admin/professional-reviews/:id/decision')
  decide(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.reviews.decide(actor, id, body);
  }
}
