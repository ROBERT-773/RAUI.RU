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
  Patch,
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
import { Database, type Sql } from '../database/database';
import { Organizations } from '../organizations/organizations';
import {
  canManagePersonalCard,
  visibleProfessionals,
} from './public-profile-visibility';

const pageInput = z
  .string()
  .regex(/^[1-9][0-9]{0,8}$/)
  .transform(Number)
  .default(1);
const publicText = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !value.includes('\0'));
export const professionalReviewInput = z
  .object({
    rating: z.number().int().min(1).max(5),
    text: publicText(2000, 0).optional(),
    authorName: publicText(80).optional(),
  })
  .strict();
export const professionalReviewDecision = z
  .object({ decision: z.enum(['approve', 'reject']) })
  .strict();
export const professionalOwnerReply = z.strictObject({
  text: publicText(1500),
  version: z.number().int().nonnegative(),
});
export const professionalOwnerAppeal = z.strictObject({
  reason: publicText(1500),
});
export const professionalAppealDecision = z.strictObject({
  decision: z.enum(['dismiss', 'remove']),
  explanation: publicText(2000),
});

export function professionalRating(profileId: 'p.id' | 'profile.id') {
  return `SELECT round(avg(v.rating),1)::float8 AS rating,count(*)::int AS "reviewCount",
          count(*) FILTER (WHERE v.body<>'')::int AS "writtenReviewCount"
          FROM professional_reviews v WHERE v.profile_id=${profileId} AND v.state='approved'`;
}

export function publicProfessionalRating(profile: 'p' | 'profile') {
  return `SELECT CASE WHEN ${profile}.show_rating THEN summary.rating END AS rating,
          CASE WHEN ${profile}.show_rating THEN summary."reviewCount" ELSE summary."writtenReviewCount" END AS "reviewCount",
          summary."writtenReviewCount"
          FROM (${professionalRating(`${profile}.id`)}) summary`;
}
const publicWrittenReview = "v.state='approved' AND v.body<>''";
const publicReviewOrder = 'v.created_at DESC,v.id DESC';
// POSIX space alone can omit the Unicode separators in databases using C locale.
const reviewSpaces = String.raw`U&'[[:space:]\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF]+'`;
export const recentProfessionalReviewExcerpt = `(
  SELECT CASE WHEN char_length(excerpt.text)>160
         THEN rtrim(left(excerpt.text,159),' …') || '…' ELSE excerpt.text END
  FROM professional_reviews v
  CROSS JOIN LATERAL (SELECT btrim(regexp_replace(v.body,${reviewSpaces},' ','g')) AS text) excerpt
  WHERE v.profile_id=p.id AND ${publicWrittenReview} AND excerpt.text<>''
  ORDER BY ${publicReviewOrder} LIMIT 1
)`;
const reviewBody = `v.id,v.rating,v.body AS text,v.author_name AS "authorName"`;
const reviewFields = `${reviewBody},v.created_at AS "createdAt"`;
const reviewTimestamp = (
  column: 'v.created_at' | 'r.created_at' | 'a.created_at' | 'a.decided_at',
) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const publicReply = `CASE WHEN r.review_id IS NOT NULL THEN
  jsonb_build_object('text',r.body,'createdAt',${reviewTimestamp('r.created_at')}) END AS "ownerReply"`;
const ownerReviewFields = `${reviewBody},${reviewTimestamp('v.created_at')} AS "createdAt",
  CASE WHEN r.review_id IS NOT NULL THEN jsonb_build_object(
    'text',r.body,'createdAt',${reviewTimestamp('r.created_at')},'version',r.version) END AS "ownerReply",
  CASE WHEN a.review_id IS NOT NULL THEN jsonb_build_object(
    'state',a.state,'reason',a.reason,'explanation',a.explanation,
    'createdAt',${reviewTimestamp('a.created_at')},'decidedAt',${reviewTimestamp('a.decided_at')}) END AS appeal`;
const ownerReviewJoins = `LEFT JOIN professional_review_replies r ON r.review_id=v.id
  LEFT JOIN professional_review_appeals a ON a.review_id=v.id`;
const ownerVisibleReview =
  "(v.state='approved' OR (v.state='removed' AND a.state='removed'))";
const affiliated = `(p.agent_id IS NOT DISTINCT FROM $2::uuid OR EXISTS(
  SELECT 1 FROM memberships m WHERE m.organization_id=p.agency_id AND m.user_id=$2 AND m.active))`;
type ReviewProfile = { agent_id: string | null; agency_id: string | null };
type OwnerReview = {
  id: string;
  rating: number;
  text: string;
  authorName: string;
  createdAt: string;
  ownerReply: { text: string; createdAt: string; version: number } | null;
  appeal: {
    state: 'pending' | 'dismissed' | 'removed';
    reason: string;
    explanation: string | null;
    createdAt: string;
    decidedAt: string | null;
  } | null;
};

@Injectable()
export class ProfessionalReviews {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly organizations: Organizations,
  ) {}

  async list(id: string, after: unknown) {
    const page = parse(pageInput, after);
    const [result] = await this.db.rows<{
      items: unknown[];
      rating: number | null;
      reviewCount: number;
      writtenReviewCount: number;
    }>(
      `WITH profile AS (SELECT p.id,p.show_rating ${visibleProfessionals} AND p.id=$1 LIMIT 1)
       SELECT summary.*,COALESCE((SELECT jsonb_agg(row ORDER BY row."createdAt" DESC,row.id DESC)
         FROM (SELECT ${reviewFields},${publicReply} FROM professional_reviews v
           LEFT JOIN professional_review_replies r ON r.review_id=v.id
           WHERE v.profile_id=profile.id AND ${publicWrittenReview}
           ORDER BY ${publicReviewOrder} LIMIT 10 OFFSET $2) AS row), '[]'::jsonb) AS items
       FROM profile CROSS JOIN LATERAL (${publicProfessionalRating('profile')}) summary`,
      [parse(uuid, id), (page - 1) * 10],
    );
    if (!result) throw new NotFoundException();
    return { ...result, page, hasMore: page * 10 < result.writtenReviewCount };
  }

  async submit(actor: Actor, id: string, body: unknown) {
    const profileId = parse(uuid, id);
    const {
      rating,
      text = '',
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
        `SELECT id,CASE WHEN state='removed' THEN 'rejected' ELSE state END AS state
         FROM professional_reviews WHERE profile_id=$1 AND author_id=$2 AND author_name=$3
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

  private async ownerProfile(actor: Actor, profileId: string, sql?: Sql) {
    const [profile] = await this.db.rows<ReviewProfile>(
      'SELECT agent_id,agency_id FROM public_professional_profiles WHERE id=$1',
      [profileId],
      sql,
    );
    if (!profile) throw new NotFoundException();
    if (
      profile.agent_id === actor.id &&
      (await canManagePersonalCard(sql ?? this.db.pool, actor))
    )
      return;
    if (profile.agency_id) {
      try {
        const permission = await this.organizations.permission(
          actor,
          profile.agency_id,
          true,
          sql,
        );
        if (permission.kind === 'agency') return;
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    throw new NotFoundException();
  }

  private async ownerReview(profileId: string, reviewId: string, sql?: Sql) {
    const [review] = await this.db.rows<OwnerReview>(
      `SELECT ${ownerReviewFields} FROM professional_reviews v ${ownerReviewJoins}
       WHERE v.profile_id=$1 AND v.id=$2 AND ${ownerVisibleReview}`,
      [profileId, reviewId],
      sql,
    );
    if (!review) throw new NotFoundException();
    return review;
  }

  async ownList(actor: Actor, rawProfile: string, after: unknown) {
    const profileId = parse(uuid, rawProfile);
    const page = parse(pageInput, after);
    await this.ownerProfile(actor, profileId);
    const [result] = await this.db.rows<{
      items: OwnerReview[];
      rating: number | null;
      reviewCount: number;
      writtenReviewCount: number;
    }>(
      `WITH profile AS (SELECT id FROM public_professional_profiles WHERE id=$1)
       SELECT summary.*,COALESCE((SELECT jsonb_agg(row ORDER BY row."createdAt" DESC,row.id DESC)
         FROM (SELECT ${ownerReviewFields} FROM professional_reviews v ${ownerReviewJoins}
           WHERE v.profile_id=profile.id AND ${ownerVisibleReview}
           ORDER BY v.created_at DESC,v.id DESC LIMIT 11 OFFSET $2) AS row), '[]'::jsonb) AS items
       FROM profile CROSS JOIN LATERAL (${professionalRating('profile.id')}) summary`,
      [profileId, (page - 1) * 10],
    );
    if (!result) throw new NotFoundException();
    return {
      ...result,
      items: result.items.slice(0, 10),
      page,
      hasMore: result.items.length > 10,
    };
  }

  async ownDetail(actor: Actor, rawProfile: string, rawReview: string) {
    const profileId = parse(uuid, rawProfile),
      reviewId = parse(uuid, rawReview);
    await this.ownerProfile(actor, profileId);
    return this.ownerReview(profileId, reviewId);
  }

  private async lockOwnedReview(
    actor: Actor,
    profileId: string,
    reviewId: string,
    sql: Sql,
  ) {
    const [review] = await this.db.rows<{ state: string }>(
      `SELECT state FROM professional_reviews
       WHERE id=$1 AND profile_id=$2 AND state IN ('approved','removed') FOR UPDATE`,
      [reviewId, profileId],
      sql,
    );
    if (!review) throw new NotFoundException();
    const [account] = await this.db.rows<{ role: Actor['role'] }>(
      `SELECT u.role FROM users u JOIN sessions s ON s.user_id=u.id
       WHERE u.id=$1 AND s.id=$2 AND u.active AND u.registration_approval_state='approved'
         AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF u,s`,
      [actor.id, actor.session_id],
      sql,
    );
    if (!account) throw new ForbiddenException();
    await this.ownerProfile({ ...actor, role: account.role }, profileId, sql);
    return review;
  }

  async reply(
    actor: Actor,
    rawProfile: string,
    rawReview: string,
    body: unknown,
  ) {
    const profileId = parse(uuid, rawProfile),
      reviewId = parse(uuid, rawReview);
    const input = parse(professionalOwnerReply, body);
    await this.ownerProfile(actor, profileId);
    return this.db.transaction(async (sql) => {
      const { state } = await this.lockOwnedReview(
        actor,
        profileId,
        reviewId,
        sql,
      );
      if (state !== 'approved')
        throw new ConflictException('Отзыв снят с публикации.');
      const current = await this.ownerReview(profileId, reviewId, sql);
      if (!current.text)
        throw new ConflictException({
          code: 'professional_review_text_required',
          message: 'Ответ доступен для отзывов с текстом.',
        });
      if (current.ownerReply?.text === input.text) return current;
      if ((current.ownerReply?.version ?? 0) !== input.version)
        throw new ConflictException('Ответ уже изменился. Обновите отзыв.');
      await sql.query(
        `INSERT INTO professional_review_replies(review_id,author_id,body) VALUES($1,$2,$3)
         ON CONFLICT(review_id) DO UPDATE SET author_id=excluded.author_id,
           body=excluded.body,version=professional_review_replies.version+1`,
        [reviewId, actor.id, input.text],
      );
      return this.ownerReview(profileId, reviewId, sql);
    });
  }

  async appeal(
    actor: Actor,
    rawProfile: string,
    rawReview: string,
    body: unknown,
  ) {
    const profileId = parse(uuid, rawProfile),
      reviewId = parse(uuid, rawReview);
    const { reason } = parse(professionalOwnerAppeal, body);
    await this.ownerProfile(actor, profileId);
    return this.db.transaction(async (sql) => {
      const { state } = await this.lockOwnedReview(
        actor,
        profileId,
        reviewId,
        sql,
      );
      const current = await this.ownerReview(profileId, reviewId, sql);
      if (current.appeal) {
        if (current.appeal.reason !== reason)
          throw new ConflictException('Этот отзыв уже обжалован.');
        return current;
      }
      if (state !== 'approved') throw new NotFoundException();
      await sql.query(
        'INSERT INTO professional_review_appeals(review_id,submitted_by,reason) VALUES($1,$2,$3)',
        [reviewId, actor.id, reason],
      );
      await this.audit.record(
        sql,
        actor.id,
        'professional.review.appealed',
        'professional_review',
        reviewId,
      );
      return this.ownerReview(profileId, reviewId, sql);
    });
  }

  async pendingAppeals(actor: Actor, after: unknown) {
    const page = parse(pageInput, after);
    const rows = await this.db.rows(
      `SELECT ${ownerReviewFields},p.id AS "profileId",p.display_name AS "profileName"
       FROM professional_reviews v JOIN public_professional_profiles p ON p.id=v.profile_id
       ${ownerReviewJoins}
       WHERE a.state='pending' AND v.state='approved'
         AND v.author_id<>$2 AND v.decided_by IS DISTINCT FROM $2
         AND a.submitted_by<>$2 AND NOT ${affiliated}
       ORDER BY a.created_at,v.id LIMIT 26 OFFSET $1`,
      [(page - 1) * 25, actor.id],
    );
    const canDecide = await this.canDecide(actor);
    return {
      items: rows.slice(0, 25),
      page,
      hasMore: rows.length > 25,
      canDecide,
    };
  }

  async decideAppeal(actor: Actor, rawReview: string, body: unknown) {
    const reviewId = parse(uuid, rawReview);
    const input = parse(professionalAppealDecision, body);
    const state = input.decision === 'remove' ? 'removed' : 'dismissed';
    return this.db.transaction(async (sql) => {
      const [review] = await this.db.rows<
        ReviewProfile & {
          profile_id: string;
          author_id: string;
          decided_by: string;
          submitted_by: string;
          explanation: string | null;
          state: NonNullable<OwnerReview['appeal']>['state'];
          review_state: string;
        }
      >(
        `SELECT v.profile_id,v.author_id,v.decided_by,p.agent_id,p.agency_id,
           a.submitted_by,a.explanation,a.state,v.state AS review_state
         FROM professional_reviews v JOIN public_professional_profiles p ON p.id=v.profile_id
         JOIN professional_review_appeals a ON a.review_id=v.id
         WHERE v.id=$1 FOR UPDATE OF v,a`,
        [reviewId],
        sql,
      );
      if (!review) throw new NotFoundException();
      await this.requireDecider(actor, sql);
      const related = [
        review.author_id,
        review.decided_by,
        review.submitted_by,
        review.agent_id,
      ];
      if (related.includes(actor.id))
        throw new ForbiddenException(
          'Нельзя рассматривать связанную с вами жалобу.',
        );
      if (review.agency_id) {
        await sql.query('SELECT id FROM organizations WHERE id=$1 FOR SHARE', [
          review.agency_id,
        ]);
        const [membership] = await this.db.rows(
          'SELECT user_id FROM memberships WHERE organization_id=$1 AND user_id=$2 AND active FOR SHARE',
          [review.agency_id, actor.id],
          sql,
        );
        if (membership)
          throw new ForbiddenException(
            'Нельзя рассматривать связанную с вами жалобу.',
          );
      }
      if (review.state === state && review.explanation === input.explanation)
        return this.ownerReview(review.profile_id, reviewId, sql);
      if (review.state !== 'pending' || review.review_state !== 'approved')
        throw new ConflictException('Жалоба уже рассмотрена.');
      await sql.query(
        `UPDATE professional_review_appeals SET state=$2,explanation=$3,
           decided_by=$4,decided_at=statement_timestamp() WHERE review_id=$1`,
        [reviewId, state, input.explanation, actor.id],
      );
      if (state === 'removed')
        await sql.query(
          "UPDATE professional_reviews SET state='removed' WHERE id=$1",
          [reviewId],
        );
      await this.audit.record(
        sql,
        actor.id,
        'professional.review.appeal.decided',
        'professional_review',
        reviewId,
        { state },
      );
      return this.ownerReview(review.profile_id, reviewId, sql);
    });
  }

  private async canDecide(actor: Actor, sql?: Sql) {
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
       ${sql ? 'FOR SHARE OF u,s' : ''}`,
      [actor.id, actor.session_id, loadConfig().STAFF_TOTP_REQUIRED === 'true'],
      sql,
    );
    return Boolean(authorized);
  }

  private async requireDecider(actor: Actor, sql: Sql) {
    if (!(await this.canDecide(actor, sql))) throw new ForbiddenException();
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
      await this.requireDecider(actor, sql);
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

  @Get('account/professional-reviews/:profileId')
  @Header('Cache-Control', 'private, no-store')
  ownList(
    @CurrentActor() actor: Actor,
    @Param('profileId') profileId: string,
    @Query('page') page: unknown,
  ) {
    return this.reviews.ownList(actor, profileId, page);
  }

  @Get('account/professional-reviews/:profileId/:reviewId')
  @Header('Cache-Control', 'private, no-store')
  ownDetail(
    @CurrentActor() actor: Actor,
    @Param('profileId') profileId: string,
    @Param('reviewId') reviewId: string,
  ) {
    return this.reviews.ownDetail(actor, profileId, reviewId);
  }

  @Patch('account/professional-reviews/:profileId/:reviewId/reply')
  @Header('Cache-Control', 'private, no-store')
  reply(
    @CurrentActor() actor: Actor,
    @Param('profileId') profileId: string,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ) {
    return this.reviews.reply(actor, profileId, reviewId, body);
  }

  @Post('account/professional-reviews/:profileId/:reviewId/appeal')
  @Header('Cache-Control', 'private, no-store')
  appeal(
    @CurrentActor() actor: Actor,
    @Param('profileId') profileId: string,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ) {
    return this.reviews.appeal(actor, profileId, reviewId, body);
  }

  @StaffPermissionOnly('moderation.read')
  @Header('Cache-Control', 'private, no-store')
  @Get('admin/professional-review-appeals')
  pendingAppeals(@CurrentActor() actor: Actor, @Query('page') page: unknown) {
    return this.reviews.pendingAppeals(actor, page);
  }

  @StaffPermissionOnly('moderation.decide')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  @Post('admin/professional-review-appeals/:reviewId/decision')
  decideAppeal(
    @CurrentActor() actor: Actor,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ) {
    return this.reviews.decideAppeal(actor, reviewId, body);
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
