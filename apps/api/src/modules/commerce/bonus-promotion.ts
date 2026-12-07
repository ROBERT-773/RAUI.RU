import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Injectable,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { Actor, CurrentActor, parse, uuid } from '../../common/security';
import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';
import { RegionCatalogue } from '../geo/regions';
import { ListingAccess } from '../listings/access';
import { CommerceFeatures } from './features';
import { bonusShowcaseSlots } from './bonus-signals';

const starterBalance = 10000;
const offerByKind = {
  highlight: { kind: 'highlight', cost: 100, durationHours: 168 },
  bump: { kind: 'bump', cost: 50, cooldownHours: 24 },
  showcase: { kind: 'showcase', cost: 300, durationHours: 168 },
} as const;
const offers = Object.values(offerByKind);
const kind = z.enum(['highlight', 'bump', 'showcase']);
export const bonusPromotionInput = z.strictObject({ listingId: uuid, kind });
const activation = z.strictObject({
  listingId: uuid,
  kind,
  startedAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
});
const balance = z.int().nonnegative();
const offer = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('highlight'),
    cost: z.int().positive(),
    durationHours: z.int().positive(),
  }),
  z.strictObject({
    kind: z.literal('bump'),
    cost: z.int().positive(),
    cooldownHours: z.int().positive(),
  }),
  z.strictObject({
    kind: z.literal('showcase'),
    cost: z.int().positive(),
    durationHours: z.int().positive(),
  }),
]);
export const bonusTariffsResponse = z.strictObject({
  starterBalance: balance,
  offers: z.array(offer),
});
export const bonusTariffs = { starterBalance, offers } satisfies z.infer<
  typeof bonusTariffsResponse
>;
export const bonusCreditsResponse = bonusTariffsResponse
  .omit({ starterBalance: true })
  .extend({
    balance,
    recent: z.array(activation),
  });
export const bonusActivationResponse = activation.extend({ balance });
const conflictCode = z.enum([
  'BONUS_LISTING_NOT_PUBLISHED',
  'BONUS_PROMOTION_ACTIVE',
  'BONUS_BUMP_COOLDOWN',
  'BONUS_INSUFFICIENT',
  'BONUS_SHOWCASE_FULL',
  'BONUS_SHOWCASE_PHOTO_REQUIRED',
  'BONUS_SHOWCASE_REGION_REQUIRED',
]);
export const bonusConflictResponse = z.looseObject({
  code: conflictCode.optional(),
  message: z.string(),
});

function decline(code: z.infer<typeof conflictCode>, message: string): never {
  throw new ConflictException({ code, message });
}

type Activation = z.infer<typeof activation>;
type ActivationRow = Omit<Activation, 'startedAt' | 'endsAt'> & {
  startedAt: Date;
  endsAt: Date;
};
function dates({
  listingId,
  kind,
  startedAt,
  endsAt,
}: ActivationRow): Activation {
  return {
    listingId,
    kind,
    startedAt: startedAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

@Injectable()
export class BonusPromotionCredits {
  constructor(
    private readonly db: Database,
    private readonly access: ListingAccess,
    private readonly regions: RegionCatalogue,
    private readonly idempotency: CommerceFeatures,
    private readonly audit: Audit,
  ) {}

  private async requireEligibleSeller(userId: string, sql?: Sql) {
    const [seller] = await this.db.rows(
      `SELECT u.id FROM users u
       WHERE u.id=$1 AND u.active AND u.registration_approval_state='approved'
         AND u.role IN ('owner','agent','agency','developer')
         AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM staff_permission_grants g WHERE g.user_id=u.id)`,
      [userId],
      sql,
    );
    if (!seller)
      throw new ForbiddenException(
        'Бонусы доступны подтверждённым продавцам после одобрения регистрации.',
      );
  }

  private async ensureBalance(userId: string, sql: Sql) {
    // Keep the publication lock order. Recheck the account and staff grants
    // in the following statement, after any concurrent account change commits.
    await sql.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE', [
      userId,
    ]);
    await this.requireEligibleSeller(userId, sql);
    await sql.query(
      'INSERT INTO bonus_promotion_balances(user_id,balance) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING',
      [userId, starterBalance],
    );
  }

  async read(actor: Actor): Promise<z.infer<typeof bonusCreditsResponse>> {
    return this.db.transaction(async (sql) => {
      await this.ensureBalance(actor.id, sql);
      const [current] = await this.db.rows<{ balance: number }>(
        'SELECT balance FROM bonus_promotion_balances WHERE user_id=$1',
        [actor.id],
        sql,
      );
      const recent = await this.db.rows<ActivationRow>(
        `SELECT a.listing_id AS "listingId",a.kind,a.started_at AS "startedAt",a.ends_at AS "endsAt"
         FROM bonus_promotion_activations a
         JOIN public_search_listings visible ON visible.id=a.listing_id
         JOIN listings l ON l.id=visible.id
         WHERE a.started_at<=statement_timestamp() AND a.ends_at>statement_timestamp()
           AND l.deleted_at IS NULL
           AND (a.kind='bump' OR a.started_at>=visible.published_at)
           AND ((l.organization_id IS NULL AND l.seller_id=$1) OR EXISTS (
             SELECT 1 FROM organizations o JOIN memberships m ON m.organization_id=o.id
             WHERE o.id=l.organization_id AND o.active AND m.user_id=$1 AND m.active))
         ORDER BY a.started_at DESC,a.id DESC`,
        [actor.id],
        sql,
      );
      return { balance: current!.balance, offers, recent: recent.map(dates) };
    });
  }

  private async reserveShowcaseRegion(listingId: string, sql: Sql) {
    const [location] = await this.db.rows<{ region_code: string | null }>(
      'SELECT region_code FROM public_search_listings WHERE id=$1',
      [listingId],
      sql,
    );
    if (!location?.region_code)
      decline(
        'BONUS_SHOWCASE_REGION_REQUIRED',
        'Для показа на главной нужен указанный регион объекта.',
      );
    const region = location.region_code;
    this.regions.assertConfigured(region);
    const [photo] = await this.db.rows(
      `SELECT 1 FROM media m WHERE m.listing_id=$1 AND m.kind='photo'
        AND m.state='ready' AND m.variants ? 'small' LIMIT 1`,
      [listingId],
      sql,
    );
    if (!photo)
      decline(
        'BONUS_SHOWCASE_PHOTO_REQUIRED',
        'Для показа на главной нужна опубликованная фотография.',
      );

    await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `raui:bonus-showcase:${region}`,
    ]);
    const [capacity] = await this.db.rows<{ used: number }>(
      `SELECT COUNT(*)::int AS used FROM bonus_promotion_activations a
       JOIN public_search_listings visible ON visible.id=a.listing_id AND visible.region_code=a.region_code
       WHERE a.kind='showcase' AND a.region_code=$1 AND a.ends_at>statement_timestamp()
         AND a.started_at>=visible.published_at AND a.started_at<=statement_timestamp()`,
      [region],
      sql,
    );
    if (capacity!.used >= bonusShowcaseSlots)
      decline(
        'BONUS_SHOWCASE_FULL',
        'Места на главной в этом регионе заняты. Попробуйте позже.',
      );
    return region;
  }

  async activate(
    actor: Actor,
    body: unknown,
    key: unknown,
  ): Promise<z.infer<typeof bonusActivationResponse>> {
    const input = parse(bonusPromotionInput, body);
    await this.requireEligibleSeller(actor.id);
    return this.idempotency.idempotent(
      actor,
      'bonus-promotion.activate',
      key,
      input,
      async (sql) => {
        await this.ensureBalance(actor.id, sql);
        await this.access.get(actor, input.listingId, sql, true);
        if (!(await this.access.visible(input.listingId, sql)))
          decline(
            'BONUS_LISTING_NOT_PUBLISHED',
            'Продвигать можно действующее опубликованное объявление.',
          );
        const [active] = await this.db.rows(
          `SELECT 1 FROM bonus_promotion_activations a JOIN listings l ON l.id=a.listing_id
         WHERE a.listing_id=$1 AND a.kind=$2 AND a.ends_at>statement_timestamp()
           AND a.started_at<=statement_timestamp()
           AND (a.kind='bump' OR a.started_at>=l.published_at)
         LIMIT 1`,
          [input.listingId, input.kind],
          sql,
        );
        if (active) {
          if (input.kind === 'bump')
            decline(
              'BONUS_BUMP_COOLDOWN',
              'Следующее поднятие доступно через 24 часа после предыдущего.',
            );
          decline('BONUS_PROMOTION_ACTIVE', 'Это продвижение уже действует.');
        }

        const region =
          input.kind === 'showcase'
            ? await this.reserveShowcaseRegion(input.listingId, sql)
            : null;
        const offer = offerByKind[input.kind];
        const hours =
          'durationHours' in offer ? offer.durationHours : offer.cooldownHours;
        const [updated] = await this.db.rows<{ balance: number }>(
          `UPDATE bonus_promotion_balances SET balance=balance-$2
         WHERE user_id=$1 AND balance >= $2 RETURNING balance`,
          [actor.id, offer.cost],
          sql,
        );
        if (!updated) decline('BONUS_INSUFFICIENT', 'Недостаточно бонусов.');
        const [created] = await this.db.rows<ActivationRow & { id: string }>(
          `INSERT INTO bonus_promotion_activations(user_id,listing_id,kind,cost,started_at,ends_at,region_code)
         VALUES($1,$2,$3,$4,statement_timestamp(),statement_timestamp()+make_interval(hours=>$5),$6)
         RETURNING id,listing_id AS "listingId",kind,started_at AS "startedAt",ends_at AS "endsAt"`,
          [actor.id, input.listingId, input.kind, offer.cost, hours, region],
          sql,
        );
        if (input.kind === 'bump')
          await sql.query(
            `INSERT INTO search_jobs(listing_id) VALUES($1)
           ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now()`,
            [input.listingId],
          );
        await this.audit.record(
          sql,
          actor.id,
          'commerce.bonus_promotion.activated',
          'bonus_promotion_activation',
          created!.id,
          {
            listingId: input.listingId,
            kind: input.kind,
            cost: offer.cost,
          },
        );
        return { balance: updated.balance, ...dates(created!) };
      },
    );
  }
}

@Controller('v1/account/promotion-credits')
export class BonusPromotionController {
  constructor(private readonly credits: BonusPromotionCredits) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@CurrentActor() actor: Actor) {
    return this.credits.read(actor);
  }

  @Post('activate')
  @Header('Cache-Control', 'private, no-store')
  activate(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.credits.activate(actor, body, key);
  }
}
