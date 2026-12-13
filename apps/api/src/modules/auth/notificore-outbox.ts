import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
} from 'node:crypto';
import {
  loadConfig,
  notificoreSmsConfig,
  phoneOtpCapability,
} from '../../config';
import { Database, type Sql } from '../database/database';
import {
  checkNotificoreSms,
  notificoreReference,
  sendNotificoreSms,
} from './notificore-sms';
import type { PhoneOtpMessage } from './phone-otp-delivery';

export type NotificoreDeliveryError =
  'invalid_number' | 'insufficient_balance' | 'temporarily_unavailable';
export type SmsDeliveryStatus =
  | { delivery: 'unknown' | 'accepted' }
  | { delivery: 'unavailable'; deliveryError: NotificoreDeliveryError };

type Job = {
  id: string;
  sealed: Buffer;
  attempts: number;
  prior_attempts: number;
  lease_id: string;
};
type QueuedMessage = Omit<PhoneOtpMessage, 'code'>;
const maxAttempts = 3;
const idleDelay = 500;
const parallelSends = 4;

function outboxKey(pepper: string) {
  return createHmac('sha256', Buffer.from(pepper, 'base64url'))
    .update('raui:sms-notificore-outbox:v1')
    .digest();
}

function deriveSmsCode(challengeId: string, pepper: string) {
  // The random challenge UUID and domain-separated pepper reproduce the code without storing it.
  for (let nonce = 0; ; nonce++) {
    const sample = createHmac('sha256', Buffer.from(pepper, 'base64url'))
      .update(`raui:sms-notificore-code:v1:${challengeId}:${nonce}`)
      .digest()
      .readUInt32BE(0);
    if (sample < 4_294_000_000)
      return String(sample % 1_000_000).padStart(6, '0');
  }
}

export function smsChallengeCode(challengeId: string) {
  const config = loadConfig();
  return notificoreSmsConfig(config) && config.PHONE_OTP_PEPPER
    ? deriveSmsCode(challengeId, config.PHONE_OTP_PEPPER)
    : String(randomInt(1_000_000)).padStart(6, '0');
}

function seal(message: QueuedMessage, pepper: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', outboxKey(pepper), nonce);
  cipher.setAAD(Buffer.from(message.challengeId));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(message)),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}

function unseal(job: Job, pepper: string): QueuedMessage {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    outboxKey(pepper),
    job.sealed.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(job.id));
  decipher.setAuthTag(job.sealed.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      decipher.update(job.sealed.subarray(28)),
      decipher.final(),
    ]).toString('utf8'),
  ) as QueuedMessage;
}

/** Use inside the challenge allocation transaction so it cannot commit without its SMS job. */
export async function enqueueNotificoreSms(sql: Sql, message: QueuedMessage) {
  const config = loadConfig();
  if (!notificoreSmsConfig(config) || !phoneOtpCapability(config).available)
    return false;
  await sql.query(
    'INSERT INTO sms_notificore_outbox(id,sealed,expires_at) VALUES($1,$2,$3)',
    [
      message.challengeId,
      seal(message, config.PHONE_OTP_PEPPER!),
      message.expiresAt,
    ],
  );
  return true;
}

export async function readSmsDelivery(
  sql: Sql,
  challengeId: string,
): Promise<SmsDeliveryStatus | undefined> {
  const { rows } = await sql.query<{
    state: string;
    delivery_error: NotificoreDeliveryError | null;
  }>(
    'SELECT state,delivery_error FROM sms_notificore_outbox WHERE id=$1 AND expires_at>clock_timestamp()',
    [challengeId],
  );
  const row = rows[0];
  if (!row) return;
  if (row.state === 'rejected')
    return { delivery: 'unavailable', deliveryError: row.delivery_error! };
  return { delivery: row.state === 'accepted' ? 'accepted' : 'unknown' };
}

@Injectable()
export class NotificoreSmsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificoreSmsWorker.name);
  private timer?: ReturnType<typeof setTimeout>;
  private inFlight?: Promise<void>;
  private stopping = false;
  private cleanupAfter = 0;

  constructor(private readonly db: Database) {}

  onModuleInit() {
    const config = loadConfig();
    if (notificoreSmsConfig(config) && phoneOtpCapability(config).available)
      this.schedule(0);
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.inFlight;
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      this.inFlight = this.drainOnce()
        .then((count) => {
          if (!this.stopping)
            this.schedule(count >= parallelSends ? 0 : idleDelay);
        })
        .catch(() => {
          this.logger.warn('auth.sms.notificore.outbox_unavailable');
          if (!this.stopping) this.schedule(2500);
        });
    }, delay);
    this.timer.unref();
  }

  async drainOnce() {
    const config = loadConfig();
    const adapter = notificoreSmsConfig(config);
    if (
      !adapter ||
      !config.PHONE_OTP_PEPPER ||
      !phoneOtpCapability(config).available
    )
      return 0;

    if (Date.now() >= this.cleanupAfter) {
      await this.db.pool.query(`UPDATE sms_notificore_outbox SET
         sealed=NULL,state='rejected',delivery_error='temporarily_unavailable',lease_id=NULL
       WHERE id IN (SELECT id FROM sms_notificore_outbox WHERE expires_at<=clock_timestamp()
         AND state IN ('queued','sending') ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      await this.db.pool.query(`DELETE FROM sms_notificore_outbox WHERE id IN (
         SELECT id FROM sms_notificore_outbox WHERE expires_at<clock_timestamp()-interval '1 day'
         ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      this.cleanupAfter = Date.now() + 60_000;
    }

    const jobs = await this.db.rows<Job>(
      `WITH ready AS (
      SELECT id,attempts FROM sms_notificore_outbox WHERE state IN ('queued','sending')
       AND next_at<=clock_timestamp() AND expires_at>clock_timestamp()
       ORDER BY next_at,id LIMIT $1 FOR UPDATE SKIP LOCKED
    ) UPDATE sms_notificore_outbox job SET state='sending',lease_id=$2,
      attempts=least(job.attempts+1,$3),next_at=clock_timestamp()+interval '30 seconds'
      FROM ready WHERE ready.id=job.id RETURNING job.id,job.sealed,job.attempts,ready.attempts AS prior_attempts,job.lease_id`,
      [parallelSends, randomUUID(), maxAttempts],
    );

    const outcomes = await Promise.allSettled(
      jobs.map((job) => this.deliver(job, config.PHONE_OTP_PEPPER!, adapter)),
    );
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected')
        this.logger.warn('auth.sms.notificore.outbox_write_failed');
    }
    return jobs.length;
  }

  private async deliver(
    job: Job,
    pepper: string,
    adapter: NonNullable<ReturnType<typeof notificoreSmsConfig>>,
  ) {
    let message: QueuedMessage;
    try {
      message = unseal(job, pepper);
    } catch {
      await this.finish(job, 'rejected', 'temporarily_unavailable');
      return;
    }
    if (Date.parse(message.expiresAt) <= Date.now()) {
      await this.finish(job, 'rejected', 'temporarily_unavailable');
      return;
    }

    const started = performance.now();
    const existing =
      job.attempts > 1
        ? await checkNotificoreSms(notificoreReference(job.id), adapter)
        : { kind: 'not_found' as const };
    const result =
      existing.kind === 'found'
        ? { kind: 'accepted' as const }
        : existing.kind === 'not_found' &&
            job.prior_attempts < maxAttempts &&
            Date.parse(message.expiresAt) > Date.now()
          ? await sendNotificoreSms(
              { ...message, code: deriveSmsCode(job.id, pepper) },
              adapter,
            )
          : {
              kind: 'retry' as const,
              cause:
                existing.kind === 'uncertain'
                  ? existing.cause
                  : 'unexpected_reply',
            };
    if (result.kind === 'retry' && job.attempts < maxAttempts) {
      await this.db.pool.query(
        `UPDATE sms_notificore_outbox SET state='queued',lease_id=NULL,
        next_at=clock_timestamp()+$3*interval '1 second' WHERE id=$1 AND lease_id=$2`,
        [job.id, job.lease_id, 2 ** job.attempts],
      );
    } else if (result.kind === 'accepted') {
      await this.finish(job, 'accepted', null);
    } else {
      await this.finish(
        job,
        'rejected',
        result.kind === 'rejected' ? result.reason : 'temporarily_unavailable',
      );
    }
    this.logger.log({
      event: 'auth.sms.notificore',
      challengeId: job.id,
      attempt: job.attempts,
      status: result.kind,
      reason:
        result.kind === 'rejected'
          ? result.reason
          : result.kind === 'retry'
            ? result.cause
            : undefined,
      durationMs: Math.round(performance.now() - started),
    });
  }

  private async finish(
    job: Job,
    state: 'accepted' | 'rejected',
    error: NotificoreDeliveryError | null,
  ) {
    await this.db.pool.query(
      `UPDATE sms_notificore_outbox SET sealed=NULL,state=$3,delivery_error=$4,lease_id=NULL
      WHERE id=$1 AND lease_id=$2`,
      [job.id, job.lease_id, state, error],
    );
  }
}
