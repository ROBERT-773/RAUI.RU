import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  hash,
  parse,
  Public,
  StaffPermissionOnly,
  uuid,
} from '../../common/security';
import { listingPhotoOrder } from '../media/photo-order';
import { evaluateRules } from '../trust/rules';
import { Database } from '../database/database';

export const supportAdminRecipient = `u.active AND u.role='admin' AND u.registration_approval_state='approved'
  AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL`;

export const ticketTopics = z.enum([
  'login',
  'listing',
  'moderation',
  'photos',
  'complaint',
  'ownership',
  'xml',
  'commercial',
  'other',
]);
const message = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => !value.includes('\0'), 'Unsupported character');
export const ticketReceipt = z.strictObject({ receipt: z.uuidv4() });
export const ticketInput = ticketReceipt.extend({
  topic: ticketTopics,
  message,
  listingId: uuid.optional(),
});
export const ticketAnswer = z.strictObject({ reply: message });
const queueQuery = z.strictObject({
  after: uuid.optional(),
  topic: ticketTopics.optional(),
  view: z.literal('desk').optional(),
});
type Topic = z.infer<typeof ticketTopics>;
function supportPermission(topic: Topic) {
  return topic === 'complaint' || topic === 'ownership'
    ? 'support.complaints'
    : 'support.chat';
}
function allowedTopics(actor: Actor) {
  return ticketTopics.options.filter(
    (topic) =>
      actor.role === 'admin' ||
      actor.grantedStaffPermissions?.includes(supportPermission(topic)),
  );
}
const projection =
  't.id,t.topic,t.message,t.listing_id AS "listingId",t.created_at AS "createdAt",t.reply,t.replied_at AS "repliedAt"';
// Only show a public listing for an explicitly linked complaint. Ticket authors
// can supply an arbitrary UUID, including a private draft or removed listing.
const complaintListing = `CASE WHEN t.topic IN ('complaint','ownership') THEN (
  SELECT json_build_object('title',v.title,'price',v.price,'dealType',v.deal_type,
    'address',v.address,'author',seller.display_name,
    'photoId',(SELECT m.id FROM media m
      WHERE m.listing_id=v.id AND m.kind='photo' AND m.state='ready' AND m.variants ? 'small'
      ORDER BY ${listingPhotoOrder} LIMIT 1))
  FROM public_search_listings v
  JOIN listings l ON l.id=v.id JOIN users seller ON seller.id=l.seller_id
  WHERE v.id=t.listing_id
) END AS listing,`;
const adminTickets = (desk = false) => `SELECT ${projection},
  ${desk ? complaintListing : ''}
  CASE WHEN u.id IS NOT NULL THEN json_build_object('displayName',u.display_name,'role',u.role) END AS author
  FROM support_tickets t LEFT JOIN users u ON u.id=t.author_user_id`;
type Ticket = {
  id: string;
  topic: z.infer<typeof ticketTopics>;
  message: string;
  listingId: string | null;
  createdAt: Date;
  reply: string | null;
  repliedAt: Date | null;
};
type AdminTicket = Ticket & {
  author: { displayName: string; role: Actor['role'] } | null;
};

@Injectable()
export class SupportTickets {
  constructor(private readonly db: Database) {}

  submit(input: z.infer<typeof ticketInput>, actor?: Actor) {
    if (input.topic === 'complaint' && !actor)
      throw new UnauthorizedException(
        'Войдите, чтобы пожаловаться на объявление.',
      );
    const digest = hash(input.receipt);
    return this.db.transaction(async (sql) => {
      let listing:
        | {
            seller_id: string;
            title: string;
            description: string;
            price: string;
            version: number;
            published: boolean;
          }
        | undefined;
      if (input.topic === 'complaint' && input.listingId) {
        const result = await sql.query<NonNullable<typeof listing>>(
          `SELECT l.seller_id,l.title,l.description,l.price,l.version,
                  EXISTS(SELECT 1 FROM public_search_listings v WHERE v.id=l.id) AS published
           FROM listings l WHERE l.id=$1 FOR UPDATE OF l`,
          [input.listingId],
        );
        listing = result.rows[0];
        if (listing && listing.seller_id === actor?.id)
          throw new ForbiddenException({ code: 'OWN_LISTING_COMPLAINT' });
      }
      const result = await sql.query<{ id: string }>(
        `INSERT INTO support_tickets(receipt_hash,topic,message,listing_id,author_user_id)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(receipt_hash) DO NOTHING RETURNING id`,
        [
          digest,
          input.topic,
          input.message,
          input.listingId ?? null,
          actor?.id ?? null,
        ],
      );
      const created = result.rows[0];
      if (created) {
        if (listing?.published) {
          const findings = evaluateRules({
            ...listing,
            price: Number(listing.price),
          });
          // A clean description cannot disprove a report about a call, address or viewing.
          const reason = findings.length
            ? 'Проверка обнаружила: ' +
              findings.map((item) => item.code).join(', ')
            : 'Требуется проверка обстоятельств жалобы.';
          const {
            rows: [review],
          } = await sql.query<{ id: string }>(
            `INSERT INTO moderation_cases(listing_id,listing_version,complaint_review,auto_checked_at,reason)
               VALUES($1,$2,true,now(),$3)
               ON CONFLICT(listing_id) WHERE state='pending' DO UPDATE SET auto_checked_at=now()
               RETURNING id`,
            [input.listingId, listing.version, reason],
          );
          await sql.query(
            'UPDATE support_tickets SET moderation_case_id=$1 WHERE id=$2',
            [review!.id, created.id],
          );
        }
        await sql.query(
          `INSERT INTO notifications(user_id,kind,ticket_id)
           SELECT u.id,'support.ticket',$1 FROM users u WHERE ${supportAdminRecipient}`,
          [created.id],
        );
        return created;
      }
      const existing = await sql.query<{ id: string }>(
        `SELECT id FROM support_tickets WHERE receipt_hash=$1 AND topic=$2 AND message=$3
        AND listing_id IS NOT DISTINCT FROM $4::uuid`,
        [digest, input.topic, input.message, input.listingId ?? null],
      );
      if (!existing.rows[0])
        throw new ConflictException(
          'Для другого обращения откройте новую форму.',
        );
      return existing.rows[0];
    });
  }

  async read(receipt: string) {
    const [row] = await this.db.rows<Ticket>(
      `SELECT ${projection} FROM support_tickets t WHERE t.receipt_hash=$1`,
      [hash(receipt)],
    );
    if (!row) throw new NotFoundException();
    return row;
  }

  async byId(id: string, actor: Actor) {
    const [row] = await this.db.rows<AdminTicket>(
      `${adminTickets()} WHERE t.id=$1 AND t.topic=ANY($2::text[])`,
      [id, allowedTopics(actor)],
    );
    if (!row) throw new NotFoundException();
    return row;
  }

  async queue(
    { after, topic, view }: z.infer<typeof queueQuery>,
    actor: Actor,
  ) {
    const topics = allowedTopics(actor);
    if (topic && !topics.includes(topic)) throw new ForbiddenException();
    const desk = view === 'desk';
    const rows = await this.db.rows<AdminTicket>(
      `${adminTickets(desk)}
      WHERE t.topic=ANY($1::text[]) ${desk ? '' : 'AND t.reply IS NULL'}
      AND ($2::uuid IS NULL OR (t.created_at,t.id) ${desk ? '<' : '>'}
        (SELECT created_at,id FROM support_tickets WHERE id=$2 AND topic=ANY($1::text[])))
      ORDER BY ${desk ? 't.created_at DESC,t.id DESC' : 't.created_at,t.id'} LIMIT 26`,
      [topic ? [topic] : topics, after ?? null],
    );
    const items = rows.slice(0, 25);
    return { items, nextCursor: rows.length > 25 ? items.at(-1)!.id : null };
  }

  answer(id: string, reply: string, actor: Actor) {
    return this.db.transaction(async (sql) => {
      const result = await sql.query<{ reply: string | null; topic: Topic }>(
        'SELECT reply,topic FROM support_tickets WHERE id=$1 AND topic=ANY($2::text[]) FOR UPDATE',
        [id, allowedTopics(actor)],
      );
      if (!result.rows[0]) throw new NotFoundException();
      if (actor.role !== 'admin') {
        // A grant can be withdrawn while the request waits for the ticket lock.
        const grant = await sql.query(
          'SELECT 1 FROM staff_permission_grants WHERE user_id=$1 AND permission=$2 FOR SHARE',
          [actor.id, supportPermission(result.rows[0].topic)],
        );
        if (!grant.rowCount) throw new ForbiddenException();
      }
      if (result.rows[0].reply === reply) return { answered: true };
      if (result.rows[0].reply !== null)
        throw new ConflictException('На обращение уже ответили.');
      await sql.query(
        'UPDATE support_tickets SET reply=$2,replied_at=now(),replied_by=$3 WHERE id=$1',
        [id, reply, actor.id],
      );
      return { answered: true };
    });
  }
}

@Controller('v1')
export class SupportController {
  constructor(private readonly tickets: SupportTickets) {}

  @Public()
  @Post('support/tickets')
  @Header('Cache-Control', 'private, no-store')
  submit(@Body() body: unknown, @CurrentActor() actor?: Actor) {
    return this.tickets.submit(parse(ticketInput, body), actor);
  }

  @Public()
  @Post('support/tickets/status')
  @Header('Cache-Control', 'private, no-store')
  status(@Body() body: unknown) {
    return this.tickets.read(parse(ticketReceipt, body).receipt);
  }

  @StaffPermissionOnly('support.complaints', 'support.chat')
  @Get('admin/support')
  @Header('Cache-Control', 'private, no-store')
  queue(@Query() query: unknown, @CurrentActor() actor: Actor) {
    return this.tickets.queue(parse(queueQuery, query), actor);
  }

  @StaffPermissionOnly('support.complaints', 'support.chat')
  @Get('admin/support/:id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Param('id') id: string, @CurrentActor() actor: Actor) {
    return this.tickets.byId(parse(uuid, id), actor);
  }

  @StaffPermissionOnly('support.complaints', 'support.chat')
  @Post('admin/support/:id/reply')
  @Header('Cache-Control', 'private, no-store')
  answer(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentActor() actor: Actor,
  ) {
    return this.tickets.answer(
      parse(uuid, id),
      parse(ticketAnswer, body).reply,
      actor,
    );
  }
}
