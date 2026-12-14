import { eligibleInboxRows, InboxRow } from './subscription-inbox';
import { ListingSubscriptions } from './subscriptions';
import { InquiryPreferences } from './inquiry-preferences';
import {
  AccountMessageReportsController,
  AdminMessageReportsController,
  MessageReports,
} from './message-reports';
import { AccountWalletController } from '../commerce/account-wallet';
import { FeedbackController } from './feedback';
import {
  ownClientListing,
  RealtorClientController,
  RealtorClientWork,
} from './realtor-clients';
import {
  SupportController,
  SupportTickets,
  supportAdminRecipient,
} from './support';
import { loadConfig } from '../../config';
import {
  EarlyParticipants,
  EarlyParticipantController,
} from './early-participant';
import { LaunchInterest, LaunchInterestController } from './launch-interest';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import {
  NotificationTransport,
  UnconfiguredNotificationTransport,
} from './delivery';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  Idempotency,
  parse,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import {
  ListingAccess,
  ListingAccessModule,
  publicEligibility,
} from '../listings/access';
import { lockContactSeller } from '../listings/contact-settings';
import { Search, SearchModule } from '../search/search';
import { searchWithoutCursorSchema } from '../search/contracts';
import { assertSearchRegions } from '../search/geography';
import {
  PublicationQuotaModule,
  PublicationQuotas,
} from '../listings/publication-quota';
const collection = z.enum(['favorite', 'compare', 'recent']);
const page = z.object({
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
// PostgreSQL bigint IDs stay decimal strings; never coerce through JS numbers.
const notificationId = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n);
const ownedInbox = `SELECT id::text,thread_id,ticket_id,kind,listing_id,subscription_version,listing_version,payload,read_at,created_at,captured_frequency,daily_run_id,
        EXISTS(SELECT 1 FROM listing_daily_items i JOIN listing_daily_runs r ON r.id=i.run_id AND r.user_id=i.user_id
          JOIN listing_daily_candidates c ON c.id=i.candidate_id AND c.user_id=i.user_id
          WHERE i.notification_id=notifications.id AND i.user_id=notifications.user_id AND i.outcome='released'
            AND r.id=notifications.daily_run_id AND r.released_at IS NOT NULL AND r.released_at<=clock_timestamp()
            AND c.listing_id=notifications.listing_id AND c.listing_version=notifications.listing_version
            AND c.subscription_version=notifications.subscription_version AND c.kind=notifications.kind
            AND c.dedupe_key=notifications.dedupe_key AND c.payload=notifications.payload) AS daily_released
        FROM notifications WHERE user_id=$1`;
const inboxPage = z
  .object({
    cursor: notificationId.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
const saved = z
  .object({
    name: z.string().trim().min(1).max(100),
    definition: searchWithoutCursorSchema,
  })
  .strict();
const message = z.object({ body: z.string().trim().min(1).max(4000) }).strict();
@Injectable()
export class Product {
  constructor(
    readonly db: Database,
    readonly access: ListingAccess,
    readonly search: Search,
    private readonly idem: Idempotency,
  ) {}
  listingMarks(actor: Actor, query: unknown) {
    const ids = parse(
      z.array(uuid).max(100),
      typeof query === 'string' ? query.split(',') : [],
    );
    return this.db.rows<{ id: string; favorite: boolean; note: string | null }>(
      `SELECT candidate.id, f.listing_id IS NOT NULL AS favorite,n.note,
              CASE WHEN own.id IS NOT NULL THEN jsonb_build_object(
                'favorites',(SELECT count(*) FROM account_listings WHERE listing_id=own.id AND kind='favorite'),
                'contactReveals',(SELECT count(*) FROM analytics_events WHERE listing_id=own.id AND kind='contact_reveal' AND day>=CURRENT_DATE-13)
              ) END AS "ownerMetrics"
       FROM unnest($2::uuid[]) AS candidate(id)
       LEFT JOIN listings own ON own.id=candidate.id AND own.seller_id=$1 AND own.deleted_at IS NULL
       LEFT JOIN account_listings f ON f.user_id=$1 AND f.kind='favorite' AND f.listing_id=candidate.id
       LEFT JOIN listing_notes n ON n.user_id=$1 AND n.listing_id=candidate.id
       WHERE own.id IS NOT NULL OR f.listing_id IS NOT NULL OR n.note IS NOT NULL`,
      [actor.id, ids],
    );
  }
  async listingNote(actor: Actor, rawId: string) {
    const [row] = await this.db.rows<{ note: string }>(
      'SELECT note FROM listing_notes WHERE user_id=$1 AND listing_id=$2',
      [actor.id, parse(uuid, rawId)],
    );
    return { note: row?.note ?? '' };
  }
  async updateListingNote(actor: Actor, rawId: string, body: unknown) {
    const id = parse(uuid, rawId);
    const { note } = parse(
      z.strictObject({ note: z.string().trim().max(2000) }),
      body,
    );
    if (!note) {
      await this.db.rows(
        'DELETE FROM listing_notes WHERE user_id=$1 AND listing_id=$2',
        [actor.id, id],
      );
    } else {
      if (!(await this.access.visible(id))) throw new NotFoundException();
      await this.db.rows(
        'INSERT INTO listing_notes(user_id,listing_id,note) VALUES($1,$2,$3) ON CONFLICT(user_id,listing_id) DO UPDATE SET note=excluded.note',
        [actor.id, id, note],
      );
    }
    return { note };
  }
  async collection(actor: Actor, kind: unknown, body: unknown, remove = false) {
    const k = parse(collection, kind),
      id = parse(z.object({ listingId: uuid }).strict(), body).listingId;
    if (remove) {
      await this.db.rows(
        'DELETE FROM account_listings WHERE user_id=$1 AND kind=$2 AND listing_id=$3',
        [actor.id, k, id],
      );
      return { ok: true };
    }
    if (!(await this.access.visible(id))) throw new NotFoundException();
    await this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        actor.id + k,
      ]);
      if (k === 'compare') {
        const counts = await this.db.rows<{ count: string }>(
          'SELECT count(*) FROM account_listings WHERE user_id=$1 AND kind=$2 AND listing_id<>$3',
          [actor.id, k, id],
          sql,
        );
        if (Number(counts[0]!.count) >= 10)
          throw new BadRequestException('Comparison limit is 10');
      }
      await sql.query(
        'INSERT INTO account_listings(user_id,listing_id,kind) VALUES($1,$2,$3) ON CONFLICT(user_id,listing_id,kind) DO UPDATE SET updated_at=now()',
        [actor.id, id, k],
      );
      if (k === 'recent')
        await sql.query(
          "DELETE FROM account_listings WHERE user_id=$1 AND kind='recent' AND listing_id NOT IN (SELECT listing_id FROM account_listings WHERE user_id=$1 AND kind='recent' ORDER BY updated_at DESC,listing_id LIMIT 100)",
          [actor.id],
        );
    });
    return { ok: true };
  }
  async collections(actor: Actor, kind: unknown, query: unknown) {
    const k = parse(collection, kind);
    const q = parse(
      z.object({
        after: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      }),
      query,
    );
    const ids = await this.db.rows<{ listing_id: string; note: string | null }>(
      'SELECT listing_id, (SELECT note FROM listing_notes n WHERE n.user_id=account_listings.user_id AND n.listing_id=account_listings.listing_id) AS note FROM account_listings WHERE user_id=$1 AND kind=$2 AND ($3::uuid IS NULL OR listing_id>$3) ORDER BY listing_id LIMIT $4',
      [actor.id, k, q.after ?? null, q.limit],
    );
    const items = await this.search.cards(
      await this.search.publicRows(ids.map((r) => r.listing_id)),
    );
    const notes = new Map(ids.map((row) => [row.listing_id, row.note]));
    return {
      items: items.map((item) => ({
        ...item,
        privateNote: notes.get(item.id) ?? '',
      })),
      cursor: ids.length === q.limit ? ids.at(-1)!.listing_id : null,
    };
  }
  async save(actor: Actor, body: unknown, id?: string) {
    const input = parse(saved, body);
    assertSearchRegions(this.search.regions, input.definition);
    if (id) {
      const [row] = await this.db.rows(
        'UPDATE saved_searches SET name=$3,definition=$4,version=version+1 WHERE id=$1 AND user_id=$2 RETURNING *',
        [parse(uuid, id), actor.id, input.name, input.definition],
      );
      if (!row) throw new NotFoundException();
      return row;
    }
    return (
      await this.db.rows(
        'INSERT INTO saved_searches(user_id,name,definition) VALUES($1,$2,$3) RETURNING *',
        [actor.id, input.name, input.definition],
      )
    )[0];
  }
  async saved(actor: Actor, query: unknown) {
    const q = parse(
      z.object({
        after: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      }),
      query,
    );
    const items = await this.db.rows(
      'SELECT * FROM saved_searches WHERE user_id=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',
      [actor.id, q.after ?? null, q.limit],
    );
    return {
      items,
      cursor: items.length === q.limit ? items.at(-1)!.id : null,
    };
  }
  async deleteSaved(actor: Actor, id: string) {
    const rows = await this.db.rows(
      'DELETE FROM saved_searches WHERE user_id=$1 AND id=$2 RETURNING id',
      [actor.id, parse(uuid, id)],
    );
    if (!rows.length) throw new NotFoundException();
    return { ok: true };
  }
  async thread(actor: Actor, id: string, sql: Sql = this.db.pool) {
    const [row] = await this.db.rows<{
      id: string;
      buyer_id: string;
      seller_id: string;
      listing_id: string;
    }>(
      'SELECT * FROM inquiry_threads WHERE id=$1 AND (buyer_id=$2 OR seller_id=$2)',
      [parse(uuid, id), actor.id],
      sql,
    );
    if (!row) throw new NotFoundException();
    return row;
  }
  async send(
    actor: Actor,
    id: string,
    body: unknown,
    sql: Sql,
    fromListing = false,
  ) {
    const input = parse(message, body);
    const thread = await this.thread(actor, id, sql);
    const recipient =
      thread.buyer_id === actor.id ? thread.seller_id : thread.buyer_id;
    const [row] = await this.db.rows<{
      id: string;
      created_at: Date;
      thread_id: string;
      sender_id: string;
      body: string;
    }>(
      'INSERT INTO inquiry_messages(thread_id,sender_id,body) VALUES($1,$2,$3) RETURNING *',
      [id, actor.id, input.body],
      sql,
    );
    const prefs = (
      await this.db.rows<{
        in_app: boolean;
        email: boolean;
        sms: boolean;
        push: boolean;
        city_allowed: boolean;
      }>(
        `SELECT in_app,email,sms,push,(NOT $2::boolean OR cardinality(inquiry_cities)=0 OR EXISTS(
           SELECT 1 FROM public_search_listings p CROSS JOIN unnest(inquiry_cities) AS target(city)
           WHERE p.id=$3 AND replace(lower(p.locality),'ё','е')=replace(lower(target.city),'ё','е')
         )) AS city_allowed FROM notification_preferences WHERE user_id=$1`,
        [recipient, fromListing, thread.listing_id],
        sql,
      )
    )[0] ?? {
      in_app: true,
      email: false,
      sms: false,
      push: false,
      city_allowed: true,
    };
    if (
      prefs.city_allowed &&
      (prefs.in_app || prefs.email || prefs.sms || prefs.push)
    ) {
      const [n] = await this.db.rows(
        "INSERT INTO notifications(user_id,thread_id,kind) VALUES($1,$2,'message') RETURNING id",
        [recipient, id],
        sql,
      );
      for (const channel of ['email', 'sms', 'push'] as const)
        if (prefs[channel])
          await sql.query(
            'INSERT INTO notification_outbox(notification_id,channel) VALUES($1,$2)',
            [n!.id, channel],
          );
    }
    return row!;
  }
  async reply(actor: Actor, rawId: string, body: unknown, key?: string) {
    const id = parse(uuid, rawId);
    if (key === undefined)
      return this.db.transaction((sql) => this.send(actor, id, body, sql));

    const input = parse(message, body);
    const receipt = await this.idem.run(
      actor,
      'account.reply:' + id,
      key,
      input,
      async (sql) => {
        const sent = await this.send(actor, id, input, sql);
        return { id: sent.id, created_at: sent.created_at };
      },
      (sql) => this.thread(actor, id, sql),
    );
    return { ...receipt, thread_id: id, sender_id: actor.id, body: input.body };
  }
  async inquire(actor: Actor, listingId: string, body: unknown, key?: string) {
    const input = parse(message, body);
    const id = parse(uuid, listingId);
    let sellerId: string;
    const authorize = async (sql: Sql) => {
      const author = await lockContactSeller(sql, id);
      const listing = await this.access.visible(id, sql);
      if (!listing || listing.seller_id !== author.id)
        throw new NotFoundException();
      const {
        rows: [preferences],
      } = await sql.query(
        `SELECT NOT EXISTS (SELECT 1 FROM public_professional_profiles pref WHERE (pref.agent_id=l.seller_id OR pref.agency_id=l.organization_id) AND NOT pref.allow_chat) AS allowed FROM listings l WHERE l.id=$1`,
        [id],
      );
      if (author.contact_mode === 'calls' || !preferences?.allowed)
        throw new ForbiddenException({
          statusCode: 403,
          code: 'LISTING_MESSAGES_DISABLED',
          message: 'Автор принимает только звонки.',
        });
      if (listing.seller_id === actor.id)
        throw new ForbiddenException('Cannot inquire about own listing');
      sellerId = author.id;
    };
    const deliver = async (sql: Sql) => {
      const [thread] = await this.db.rows<{ id: string }>(
        'INSERT INTO inquiry_threads(listing_id,buyer_id,seller_id) VALUES($1,$2,$3) ON CONFLICT(listing_id,buyer_id) DO UPDATE SET listing_id=EXCLUDED.listing_id RETURNING id',
        [id, actor.id, sellerId],
        sql,
      );
      const sent = await this.send(actor, thread!.id, input, sql, true);
      // Keep private message text in its own table; the receipt only needs identifiers and time.
      return {
        threadId: thread!.id,
        messageId: sent.id,
        createdAt: sent.created_at,
      };
    };
    const receipt =
      key === undefined
        ? await this.db.transaction(async (sql) => {
            await authorize(sql);
            return deliver(sql);
          })
        : await this.idem.run(
            actor,
            'account.inquiry:' + id,
            key,
            input,
            deliver,
            authorize,
          );
    return {
      threadId: receipt.threadId,
      message: {
        id: receipt.messageId,
        thread_id: receipt.threadId,
        sender_id: actor.id,
        body: input.body,
        created_at: receipt.createdAt,
      },
    };
  }
  async clients(actor: Actor, after?: string) {
    const cursor = after ? parse(uuid, after) : null;
    const items = await this.db.rows(
      `SELECT DISTINCT ON(t.buyer_id) t.buyer_id AS id,u.display_name,t.id AS thread_id,l.title AS listing_title,
      count(*) OVER(PARTITION BY t.buyer_id)::int AS inquiries
      FROM inquiry_threads t JOIN users u ON u.id=t.buyer_id LEFT JOIN listings l ON l.id=t.listing_id AND ${ownClientListing}
      WHERE t.seller_id=$1 AND ($2::uuid IS NULL OR t.buyer_id>$2)
      ORDER BY t.buyer_id,t.created_at DESC,t.id DESC LIMIT 51`,
      [actor.id, cursor],
    );
    const more = items.length > 50;
    if (more) items.pop();
    return { items, cursor: more ? items.at(-1)!.id : null };
  }
  async threads(actor: Actor, query: unknown) {
    const q = parse(
      z.object({
        after: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        direction: z.literal('incoming').optional(),
      }),
      query,
    );
    const incoming = q.direction === 'incoming';
    const participant = incoming
      ? 't.seller_id=$1'
      : '(t.buyer_id=$1 OR t.seller_id=$1)';
    const cursorJoin = incoming
      ? 'LEFT JOIN inquiry_threads boundary ON boundary.id=$2 AND boundary.seller_id=$1'
      : '';
    const after = incoming
      ? '(t.created_at,t.id)<(boundary.created_at,boundary.id)'
      : 't.id>$2';
    const order = incoming ? 't.created_at DESC,t.id DESC' : 't.id';
    const items = await this.db.rows(
      `SELECT t.id,t.listing_id,t.created_at,
       (SELECT l.title FROM listings l JOIN users u ON u.id=l.seller_id
         WHERE l.id=t.listing_id AND ${publicEligibility}) AS listing_title,
       counterpart.display_name AS counterpart_name,
       CASE WHEN t.seller_id=$1 THEN 'buyer' ELSE 'seller' END AS counterpart_role,
       COALESCE(last_message.created_at,t.created_at) AS last_message_at,
       last_message.preview AS last_message_preview
       FROM inquiry_threads t
       JOIN users counterpart ON counterpart.id=CASE WHEN t.seller_id=$1 THEN t.buyer_id ELSE t.seller_id END
       LEFT JOIN LATERAL (
         SELECT m.created_at, CASE
           WHEN r.state='hidden' THEN NULL
           WHEN char_length(m.body)>120 THEN left(m.body,120) || '…'
           ELSE m.body END AS preview
         FROM inquiry_messages m
         LEFT JOIN inquiry_message_reports r ON r.message_id=m.id
         WHERE m.thread_id=t.id ORDER BY m.id DESC LIMIT 1
       ) last_message ON true
       ${cursorJoin}
       WHERE ${participant} AND ($2::uuid IS NULL OR ${after})
       ORDER BY ${order} LIMIT $3`,
      [actor.id, q.after ?? null, q.limit],
    );
    return {
      items,
      cursor: items.length === q.limit ? items.at(-1)!.id : null,
    };
  }
  async messages(actor: Actor, id: string, query: unknown) {
    await this.thread(actor, id);
    const q = parse(page, query);
    const items = await this.db.rows(
      `SELECT m.id,m.sender_id,
         CASE WHEN r.state='hidden' THEN '' ELSE m.body END AS body,m.created_at,
         COALESCE(r.state='hidden',false) AS hidden,
         COALESCE(r.reporter_id=$4,false) AS reported
       FROM inquiry_messages m LEFT JOIN inquiry_message_reports r ON r.message_id=m.id
       WHERE m.thread_id=$1 AND ($2::bigint IS NULL OR m.id<$2) ORDER BY m.id DESC LIMIT $3`,
      [id, q.cursor ?? null, q.limit, actor.id],
    );
    return {
      items,
      cursor: items.length === q.limit ? items.at(-1)!.id : null,
    };
  }
  private async mayReadSupport(actor: Actor, sql: Sql) {
    if (actor.role !== 'admin') return false;
    if (loadConfig().STAFF_TOTP_REQUIRED !== 'true' && !actor.staffSession)
      return false;
    const [recipient] = await this.db.rows(
      `SELECT u.id FROM users u JOIN sessions s ON s.user_id=u.id
       WHERE u.id=$1 AND s.id=$2 AND ${supportAdminRecipient}
         AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
         AND (NOT $3::boolean OR (s.staff_assured_until>clock_timestamp() AND EXISTS (
           SELECT 1 FROM staff_totp_factors f WHERE f.user_id=u.id
             AND f.id=s.staff_totp_factor_id AND f.activated_at IS NOT NULL)))
       FOR NO KEY UPDATE OF u FOR SHARE OF s`,
      [actor.id, actor.session_id, loadConfig().STAFF_TOTP_REQUIRED === 'true'],
      sql,
    );
    return Boolean(recipient);
  }

  async notifications(actor: Actor, query: unknown) {
    const q = parse(inboxPage, query);
    return this.db.transaction(async (sql) => {
      const support = await this.mayReadSupport(actor, sql);
      const supportFilter = support ? '' : "AND kind <> 'support.ticket'";
      const rows = await this.db.rows<InboxRow>(
        `${ownedInbox} ${supportFilter} AND ($2::bigint IS NULL OR id<$2) ORDER BY notifications.id DESC LIMIT $3`,
        [actor.id, q.cursor ?? null, q.limit],
        sql,
      );
      const [unread] = support
        ? await this.db.rows<{ count: number }>(
            "SELECT count(*)::int AS count FROM notifications WHERE user_id=$1 AND kind='support.ticket' AND read_at IS NULL",
            [actor.id],
            sql,
          )
        : [];
      return {
        ...(unread && { unreadSupportCount: unread.count }),
        items: await eligibleInboxRows(
          this.db,
          this.access,
          actor.id,
          rows,
          sql,
        ),
        cursor: rows.length === q.limit ? String(rows.at(-1)!.id) : null,
      };
    });
  }
  async read(actor: Actor, id: string) {
    const parsedId = parse(notificationId, id);
    return this.db.transaction(async (sql) => {
      const support = await this.mayReadSupport(actor, sql);
      const supportFilter = support ? '' : "AND kind <> 'support.ticket'";
      const rows = await this.db.rows<InboxRow>(
        `${ownedInbox} ${supportFilter} AND id=$2::bigint`,
        [actor.id, parsedId],
        sql,
      );
      if (
        !(await eligibleInboxRows(this.db, this.access, actor.id, rows, sql))
          .length
      )
        throw new NotFoundException();
      const [row] = await this.db.rows(
        'UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND id=$2::bigint RETURNING id',
        [actor.id, parsedId],
        sql,
      );
      if (!row) throw new NotFoundException();
      return { ok: true };
    });
  }
  async preferences(actor: Actor, body?: unknown) {
    if (body === undefined)
      return (
        (
          await this.db.rows(
            'SELECT in_app,email,sms,push FROM notification_preferences WHERE user_id=$1',
            [actor.id],
          )
        )[0] ?? { in_app: true, email: false, sms: false, push: false }
      );
    const p = parse(
      z
        .object({
          in_app: z.boolean().optional(),
          email: z.boolean().optional(),
          sms: z.boolean().optional(),
          push: z.boolean().optional(),
        })
        .strict()
        .refine((changes) => Object.keys(changes).length > 0),
      body,
    );
    return this.db.transaction(async (sql) => {
      await sql.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE', [
        actor.id,
      ]);
      return (
        await this.db.rows(
          `INSERT INTO notification_preferences(user_id,in_app,email,sms,push)
           VALUES($1,COALESCE($2,true),COALESCE($3,false),COALESCE($4,false),COALESCE($5,false))
           ON CONFLICT(user_id) DO UPDATE SET in_app=COALESCE($2,notification_preferences.in_app),
             email=COALESCE($3,notification_preferences.email),sms=COALESCE($4,notification_preferences.sms),
             push=COALESCE($5,notification_preferences.push),updated_at=now() RETURNING in_app,email,sms,push`,
          [
            actor.id,
            p.in_app ?? null,
            p.email ?? null,
            p.sms ?? null,
            p.push ?? null,
          ],
          sql,
        )
      )[0];
    });
  }
}
@Controller('v1/account')
export class ProductController {
  constructor(
    readonly product: Product,
    readonly quotas: PublicationQuotas,
    readonly subscriptions: ListingSubscriptions,
    readonly inquiryPreferences: InquiryPreferences,
  ) {}
  @Get('listing-subscriptions') listingSubscriptions(
    @CurrentActor() actor: Actor,
  ) {
    return this.subscriptions.list(actor);
  }
  @Get('listing-subscriptions/:id') listingSubscription(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.subscriptions.get(actor, id);
  }
  @Post('listing-subscriptions/:id') subscribe(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.subscriptions.subscribe(actor, id, body);
  }
  @Post('listing-subscriptions/:id/disable') disableSubscription(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.subscriptions.disable(actor, id, body);
  }
  @Get('publication-quota') publicationQuota(@CurrentActor() actor: Actor) {
    return this.quotas.own(actor);
  }
  @Get('listing-marks')
  @Header('Cache-Control', 'private, no-store')
  listingMarks(@CurrentActor() actor: Actor, @Query('ids') query: unknown) {
    return this.product.listingMarks(actor, query);
  }
  @Get('listing-notes/:id')
  @Header('Cache-Control', 'private, no-store')
  listingNote(@CurrentActor() actor: Actor, @Param('id') rawId: string) {
    return this.product.listingNote(actor, rawId);
  }
  @Patch('listing-notes/:id')
  updateListingNote(
    @CurrentActor() actor: Actor,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    return this.product.updateListingNote(actor, rawId, body);
  }
  @Get('collections/:kind') collections(
    @CurrentActor() a: Actor,
    @Param('kind') k: string,
    @Query() q: unknown,
  ) {
    return this.product.collections(a, k, q);
  }
  @Post('collections/:kind') collection(
    @CurrentActor() a: Actor,
    @Param('kind') k: string,
    @Body() b: unknown,
  ) {
    return this.product.collection(a, k, b);
  }
  @Delete('collections/:kind/:id') remove(
    @CurrentActor() a: Actor,
    @Param('kind') k: string,
    @Param('id') id: string,
  ) {
    return this.product.collection(a, k, { listingId: id }, true);
  }
  @Get('saved-searches') saved(@CurrentActor() a: Actor, @Query() q: unknown) {
    return this.product.saved(a, q);
  }
  @Post('saved-searches') save(@CurrentActor() a: Actor, @Body() b: unknown) {
    return this.product.save(a, b);
  }
  @Patch('saved-searches/:id') update(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.product.save(a, b, id);
  }
  @Delete('saved-searches/:id') deleteSaved(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
  ) {
    return this.product.deleteSaved(a, id);
  }
  @Post('inquiries/:id') inquiry(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.product.inquire(a, id, b, key);
  }
  @Get('clients') clients(
    @CurrentActor() a: Actor,
    @Query('after') after?: string,
  ) {
    return this.product.clients(a, after);
  }
  @Get('threads') threads(@CurrentActor() a: Actor, @Query() q: unknown) {
    return this.product.threads(a, q);
  }
  @Get('threads/:id/messages') messages(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Query() q: unknown,
  ) {
    return this.product.messages(a, id, q);
  }
  @Post('threads/:id/messages') send(
    @CurrentActor() a: Actor,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.product.reply(a, id, b, key);
  }
  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  notifications(@CurrentActor() a: Actor, @Query() q: unknown) {
    return this.product.notifications(a, q);
  }
  @Post('notifications/:id/read')
  @Header('Cache-Control', 'private, no-store')
  read(@CurrentActor() a: Actor, @Param('id') id: string) {
    return this.product.read(a, id);
  }
  @Get('preferences') preferences(@CurrentActor() a: Actor) {
    return this.product.preferences(a);
  }
  @Patch('preferences') prefs(@CurrentActor() a: Actor, @Body() b: unknown) {
    return this.product.preferences(a, b);
  }
  @Get('inquiry-preferences')
  @Header('Cache-Control', 'private, no-store')
  inquirySettings(@CurrentActor() actor: Actor) {
    return this.inquiryPreferences.current(actor);
  }
  @Patch('inquiry-preferences')
  @Header('Cache-Control', 'private, no-store')
  updateInquirySettings(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.inquiryPreferences.save(actor, body);
  }
}
@Module({
  imports: [ListingAccessModule, SearchModule, PublicationQuotaModule],
  controllers: [
    ProductController,
    AccountMessageReportsController,
    AdminMessageReportsController,
    AccountWalletController,
    RealtorClientController,
    FeedbackController,
    SupportController,
    LaunchInterestController,
    EarlyParticipantController,
  ],
  providers: [
    Product,
    MessageReports,
    InquiryPreferences,
    RealtorClientWork,
    SupportTickets,
    LaunchInterest,
    EarlyParticipants,
    Idempotency,
    ListingSubscriptions,
    {
      provide: NotificationTransport,
      useClass: UnconfiguredNotificationTransport,
    },
  ],
  exports: [Product],
})
export class ProductModule {}
