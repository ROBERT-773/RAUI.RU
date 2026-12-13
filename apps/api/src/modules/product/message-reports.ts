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
} from '@nestjs/common';
import { z } from 'zod';
import { loadConfig } from '../../config';
import {
  Actor,
  AdminOnly,
  CurrentActor,
  parse,
  uuid,
} from '../../common/security';
import { Audit } from '../audit/audit';
import { Database } from '../database/database';
import { supportAdminRecipient } from './support';

const decimalId = /^[1-9][0-9]{0,18}$/u;
const messageId = z
  .string()
  .refine((id) => decimalId.test(id) && BigInt(id) <= 9223372036854775807n);
export const reportMessageInput = z.strictObject({
  reason: z.enum(['spam', 'abuse', 'scam', 'other']),
});
export const messageReportDecision = z.strictObject({
  action: z.enum(['dismiss', 'hide']),
});
const queueQuery = z.strictObject({ after: uuid.optional() });

@Injectable()
export class MessageReports {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
  ) {}

  async report(actor: Actor, thread: string, message: string, body: unknown) {
    const { reason } = parse(reportMessageInput, body);
    const [report] = await this.db.rows<{ id: string }>(
      `INSERT INTO inquiry_message_reports(message_id,reporter_id,reason)
       SELECT m.id,$1,$4 FROM inquiry_messages m JOIN inquiry_threads t ON t.id=m.thread_id
       WHERE t.id=$2 AND m.id=$3 AND $1 IN(t.buyer_id,t.seller_id) AND m.sender_id<>$1
       ON CONFLICT(message_id) DO UPDATE SET reporter_id=inquiry_message_reports.reporter_id
       RETURNING id`,
      [actor.id, parse(uuid, thread), parse(messageId, message), reason],
    );
    if (!report) throw new NotFoundException();
    return report;
  }

  async pending(query: unknown) {
    const { after } = parse(queueQuery, query);
    const items = await this.db.rows<{
      id: string;
      reason: z.infer<typeof reportMessageInput>['reason'];
      body: string;
      created_at: Date;
    }>(
      `SELECT r.id,r.reason,m.body,r.created_at FROM inquiry_message_reports r
       JOIN inquiry_messages m ON m.id=r.message_id
       WHERE r.state='pending' AND ($1::uuid IS NULL OR (r.created_at,r.id)>
         (SELECT b.created_at,b.id FROM inquiry_message_reports b WHERE b.id=$1))
       ORDER BY r.created_at,r.id LIMIT 21`,
      [after ?? null],
    );
    const more = items.length > 20;
    if (more) items.pop();
    return { items, cursor: more ? items.at(-1)!.id : null };
  }

  async decide(actor: Actor, id: string, body: unknown) {
    const { action } = parse(messageReportDecision, body);
    const next = action === 'hide' ? 'hidden' : 'dismissed';
    return this.db.transaction(async (sql) => {
      const active = await this.db.rows(
        `SELECT u.id FROM users u JOIN sessions s ON s.user_id=u.id
         WHERE u.id=$1 AND s.id=$2 AND ${supportAdminRecipient}
           AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
           AND (NOT $3::boolean OR (s.staff_assured_until>clock_timestamp() AND EXISTS (
             SELECT 1 FROM staff_totp_factors f WHERE f.user_id=u.id
               AND f.id=s.staff_totp_factor_id AND f.activated_at IS NOT NULL)))
         FOR NO KEY UPDATE OF u FOR SHARE OF s`,
        [
          actor.id,
          actor.session_id,
          loadConfig().STAFF_TOTP_REQUIRED === 'true',
        ],
        sql,
      );
      if (!active.length) throw new ForbiddenException();
      const [report] = await this.db.rows<{ state: string }>(
        'SELECT state FROM inquiry_message_reports WHERE id=$1 FOR UPDATE',
        [parse(uuid, id)],
        sql,
      );
      if (!report) throw new NotFoundException();
      if (report.state === next) return { state: next };
      if (report.state !== 'pending')
        throw new ConflictException('Report already decided');
      await sql.query(
        `UPDATE inquiry_message_reports SET state=$2,decided_at=clock_timestamp(),decided_by=$3 WHERE id=$1`,
        [id, next, actor.id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'message_report.decided',
        'message_report',
        id,
        { action },
      );
      return { state: next };
    });
  }
}

@Controller('v1/account/threads')
export class AccountMessageReportsController {
  constructor(private readonly reports: MessageReports) {}

  @Post(':thread/messages/:message/report')
  @Header('Cache-Control', 'private, no-store')
  report(
    @CurrentActor() actor: Actor,
    @Param('thread') thread: string,
    @Param('message') message: string,
    @Body() body: unknown,
  ) {
    return this.reports.report(actor, thread, message, body);
  }
}

@AdminOnly()
@Controller('v1/admin/message-reports')
export class AdminMessageReportsController {
  constructor(private readonly reports: MessageReports) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  pending(@Query() query: unknown) {
    return this.reports.pending(query);
  }

  @Post(':id/decision')
  @Header('Cache-Control', 'private, no-store')
  decide(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.reports.decide(actor, id, body);
  }
}
