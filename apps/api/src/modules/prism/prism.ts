import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Module,
  Post,
  Put,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import {
  Actor,
  AdminOnly,
  CurrentActor,
  parse,
  Public,
  requireStaffSession,
} from '../../common/security';
import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';
import { isProduction, loadConfig } from '../../config';
import {
  prismConfig,
  prismEvent,
  prismFeedback,
  prismSummary,
} from './contracts';

function digest(use: 'answer' | 'event' | 'session', id: string) {
  return createHash('sha256')
    .update('prism:' + use + ':' + id.toLowerCase())
    .digest();
}

// A new production service must opt in explicitly, even on a migrated database.
// Once allowed, the existing database switch still works without a restart.
function rolloutLocked() {
  const config = loadConfig();
  return config.PRISM_ROLLOUT_ENABLED === undefined
    ? isProduction(config)
    : config.PRISM_ROLLOUT_ENABLED !== 'true';
}

@Injectable()
class PrismService {
  private readonly locked = rolloutLocked();
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
  ) {}

  async config() {
    if (this.locked) return { enabled: false };
    const [setting] = await this.db.rows<{ enabled: boolean }>(
      'SELECT enabled FROM prism_settings WHERE singleton',
    );
    return { enabled: setting?.enabled === true };
  }

  private record(write: (sql: Sql) => Promise<void>) {
    if (this.locked) return Promise.resolve({ accepted: false });
    return this.db.transaction(async (sql) => {
      // Serialize disabling collection with in-flight writes, including retries.
      const [settings] = await this.db.rows<{ enabled: boolean }>(
        'SELECT enabled FROM prism_settings WHERE singleton FOR SHARE',
        [],
        sql,
      );
      if (!settings?.enabled) return { accepted: false };
      await write(sql);
      return { accepted: true };
    });
  }

  event(event: z.infer<typeof prismEvent>) {
    const topic =
      event.kind === 'question' || event.kind === 'quick'
        ? (event.topic ?? 'unknown')
        : null;
    return this.record(async (sql) => {
      await sql.query(
        `INSERT INTO prism_events(event_digest,session_digest,kind,topic)
        VALUES($1,$2,$3,$4) ON CONFLICT(event_digest) DO NOTHING`,
        [
          digest('event', event.eventId),
          digest('session', event.sessionId),
          event.kind,
          topic,
        ],
      );
    });
  }

  feedback(vote: z.infer<typeof prismFeedback>) {
    return this.record(async (sql) => {
      const params = [
        digest('answer', vote.answerId),
        vote.helpful,
        vote.topic,
        vote.comment ?? null,
      ];
      const result = await sql.query(
        `INSERT INTO prism_feedback AS f(answer_digest,helpful,topic,comment)
        VALUES($1,$2,$3,$4)
        ON CONFLICT(answer_digest) DO UPDATE SET comment=EXCLUDED.comment
        WHERE f.comment IS NULL AND EXCLUDED.comment IS NOT NULL AND
              f.helpful=EXCLUDED.helpful AND f.topic=EXCLUDED.topic`,
        params,
      );
      if (result.rowCount) return;
      // ON CONFLICT has locked the existing vote. A plain vote retry is valid
      // even if its separately submitted comment arrived in the meantime.
      const same = await sql.query(
        `SELECT 1 FROM prism_feedback
        WHERE answer_digest=$1 AND helpful=$2 AND topic=$3 AND ($4::text IS NULL OR comment=$4)`,
        params,
      );
      if (!same.rowCount)
        throw new ConflictException('Feedback already recorded');
    });
  }

  async summary() {
    // One snapshot for the counters, topics and latest comments.
    const [result] = await this.db.rows<z.infer<typeof prismSummary>>(
      `WITH events AS (
       SELECT kind,topic,session_digest FROM prism_events WHERE occurred_at >= now()-interval '30 days'
     ), votes AS (
       SELECT helpful,topic,comment,received_at,answer_digest FROM prism_feedback WHERE received_at >= now()-interval '30 days'
     )
     SELECT enabled,
       (SELECT count(DISTINCT session_digest)::int FROM events) AS sessions,
       (SELECT count(DISTINCT session_digest)::int FROM events WHERE kind='support') AS "supportSessions",
       (SELECT count(*)::int FROM votes WHERE helpful) AS helpful,
       (SELECT count(*)::int FROM votes WHERE NOT helpful) AS unhelpful,
       (SELECT jsonb_build_object(
         'open',count(*) FILTER(WHERE kind='open'),
         'reopen',count(*) FILTER(WHERE kind='reopen'),
         'close',count(*) FILTER(WHERE kind='close'),
         'support',count(*) FILTER(WHERE kind='support'),
         'question',count(*) FILTER(WHERE kind='question'),
         'quick',count(*) FILTER(WHERE kind='quick')) FROM events) AS events,
       COALESCE((SELECT jsonb_agg(t ORDER BY t.count DESC,t.topic) FROM
         (SELECT topic::text AS topic,count(*)::int AS count FROM events
          WHERE kind IN ('question','quick') GROUP BY topic) t),'[]'::jsonb) AS topics,
       COALESCE((SELECT jsonb_agg(c) FROM
         (SELECT comment,topic,helpful FROM votes WHERE comment IS NOT NULL
          ORDER BY received_at DESC,answer_digest DESC LIMIT 20) c),'[]'::jsonb) AS comments
     FROM prism_settings WHERE singleton`,
    );
    if (!result) throw new ServiceUnavailableException();
    return this.locked
      ? { ...result, enabled: false, rolloutLocked: true as const }
      : result;
  }

  change(actor: Actor, enabled: boolean) {
    if (this.locked && enabled) {
      throw new ConflictException('Включение Призмы заблокировано на сервере.');
    }
    return this.db.transaction(async (sql) => {
      const [current] = await this.db.rows<{ enabled: boolean }>(
        'SELECT enabled FROM prism_settings WHERE singleton FOR UPDATE',
        [],
        sql,
      );
      if (!current) throw new ServiceUnavailableException();
      // The request may have waited while a staff session or role was revoked.
      const admin = await sql.query(
        `SELECT 1 FROM users u JOIN sessions s ON s.user_id=u.id
         WHERE u.id=$1 AND s.id=$2 AND u.active AND u.role='admin'
           AND u.registration_approval_state='approved' AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
           AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF u,s`,
        [actor.id, actor.session_id],
      );
      if (!admin.rowCount) throw new ForbiddenException();
      await requireStaffSession(this.db, actor, sql);
      if (current.enabled !== enabled) {
        await sql.query(
          'UPDATE prism_settings SET enabled=$1 WHERE singleton',
          [enabled],
        );
        await this.audit.record(
          sql,
          actor.id,
          'prism.enabled.changed',
          'prism',
          'settings',
          { previous: current.enabled, enabled },
        );
      }
      return { enabled };
    });
  }
}

@Controller('v1')
export class PrismController {
  constructor(private readonly prism: PrismService) {}

  @Public()
  @Get('prism/config')
  config() {
    return this.prism.config();
  }

  @Public()
  @Post('prism/events')
  @HttpCode(202)
  event(@Body() body: unknown) {
    return this.prism.event(parse(prismEvent, body));
  }

  @Public()
  @Post('prism/feedback')
  @HttpCode(202)
  feedback(@Body() body: unknown) {
    return this.prism.feedback(parse(prismFeedback, body));
  }

  @AdminOnly()
  @Get('admin/prism')
  summary() {
    return this.prism.summary();
  }

  @AdminOnly()
  @Put('admin/prism')
  change(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.prism.change(actor, parse(prismConfig, body).enabled);
  }
}

@Module({ controllers: [PrismController], providers: [PrismService] })
export class PrismModule {}
