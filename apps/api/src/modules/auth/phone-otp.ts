import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Actor, hash, parse, uuid } from '../../common/security';
import { loadConfig, phoneOtpCapability } from '../../config';
import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';
import { PhoneOtpDelivery, PhoneOtpDispatch } from './phone-otp-delivery';
import { guardLoginPhoneChange } from './contact-guards';
import {
  enqueueNotificoreSms,
  readSmsDelivery,
  smsChallengeCode,
} from './notificore-outbox';
export const phoneOtpValidityMinutes = 10;
export const phoneOtpResendMinutes = 1;
export const phoneOtpMaxAttempts = 3;
const phoneOtpLockSeconds = 15 * 60;

export function phoneOtpResendAfter(createdAt: Date): string {
  return new Date(
    createdAt.getTime() + phoneOtpResendMinutes * 60_000,
  ).toISOString();
}

export interface PhoneOtpRequestResult {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
  delivery: PhoneOtpDispatch;
  deliveryStatus?: true;
}
export const phoneOtpKeySchema = z.string().regex(/^[A-Za-z0-9_-]{8,100}$/);
export const smsPhoneSchema = z.string().regex(/^\+7[0-9]{10}$/);
export const phoneOtpRequestSchema = z
  .object({ phone: smsPhoneSchema })
  .strict();
export const phoneOtpConfirmSchema = z
  .object({ challengeId: z.uuid(), code: z.string().regex(/^[0-9]{6}$/) })
  .strict();
const scope = 'phone-otp-request';
export function phoneOtpDigest(
  pepper: Buffer,
  id: string,
  user: string,
  destination: string,
  code: string,
) {
  return createHmac('sha256', pepper)
    .update(JSON.stringify(['raui.phone-otp.v1', id, user, destination, code]))
    .digest('hex');
}
export function phoneOtpDestinationDigest(pepper: Buffer, destination: string) {
  return createHmac('sha256', pepper)
    .update(JSON.stringify(['raui.phone-otp.destination.v1', destination]))
    .digest('hex');
}
export async function lockPhoneOtpDestination(sql: Sql, digest: string) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'phone-otp-destination:' + digest,
  ]);
}

export async function phoneOtpLockRemaining(sql: Sql, digest: string) {
  const { rows } = await sql.query<{ retry: number }>(
    `SELECT ceil(extract(epoch FROM reset_at-clock_timestamp()))::int AS retry
     FROM rate_limits WHERE key=$1 AND count>=$2 AND reset_at>clock_timestamp()`,
    ['auth:sms-proof:' + digest, phoneOtpMaxAttempts],
  );
  return Math.max(rows[0]?.retry ?? 0, 0);
}

export async function recordPhoneOtpFailure(
  sql: Sql,
  digest: string,
  exhausted: boolean,
) {
  // Every SMS verification uses the same destination lock, including resends.
  const { rows } = await sql.query<{ count: number }>(
    `INSERT INTO rate_limits(key,count,reset_at)
     VALUES($1,CASE WHEN $2 THEN $3 ELSE 1 END,clock_timestamp()+$4*interval '1 second')
     ON CONFLICT(key) DO UPDATE SET
       count=CASE WHEN $2 THEN $3 WHEN rate_limits.reset_at<=clock_timestamp() THEN 1 ELSE least(rate_limits.count+1,$3) END,
       reset_at=CASE WHEN $2 OR rate_limits.reset_at<=clock_timestamp() OR rate_limits.count+1>=$3
         THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
     RETURNING count`,
    [
      'auth:sms-proof:' + digest,
      exhausted,
      phoneOtpMaxAttempts,
      phoneOtpLockSeconds,
    ],
  );
  return rows[0]!.count >= phoneOtpMaxAttempts ? phoneOtpLockSeconds : 0;
}

export function phoneOtpLocked(seconds: number) {
  return new HttpException(
    {
      code: 'phone_otp_locked',
      retryAfterSeconds: seconds,
      message: 'Слишком много попыток. Попробуйте через 15 минут.',
    },
    429,
  );
}
export async function lockPhoneOtpActor(sql: Sql, actor: Actor) {
  // Serialize identity changes while permitting audit/session FK KEY SHARE locks.
  // A key-changing contact UPDATE happens only after our session lock is acquired.
  const users = await sql.query(
    'SELECT id,active,registration_approval_state FROM users WHERE id=$1 FOR NO KEY UPDATE',
    [actor.id],
  );
  const user = users.rows[0];
  if (!user?.active) throw new UnauthorizedException();
  if (
    !['pending', 'approved'].includes(
      user.registration_approval_state as string,
    )
  )
    throw new ForbiddenException();
  const sessions = await sql.query(
    'SELECT id FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE',
    [actor.session_id, actor.id],
  );
  if (!sessions.rowCount) throw new UnauthorizedException();
  // Row-lock acquisition can outlast a session without changing its tuple.
  // Evaluate wall time again after the lock, rather than accepting a stale predicate.
  const current = await sql.query(
    'SELECT id FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>clock_timestamp()',
    [actor.session_id, actor.id],
  );
  if (!current.rowCount) throw new UnauthorizedException();
}
export async function invalidatePhoneChallenges(sql: Sql, userId: string) {
  await sql.query(
    "UPDATE auth_challenges SET used_at=clock_timestamp() WHERE user_id=$1 AND purpose='phone' AND used_at IS NULL",
    [userId],
  );
  await sql.query(
    'UPDATE phone_otp_challenges SET invalidated_at=clock_timestamp() WHERE user_id=$1 AND used_at IS NULL AND invalidated_at IS NULL',
    [userId],
  );
}
async function phoneOtpSendWindow(
  sql: Sql,
  userId: string | null,
  digest: string,
  ipDigest: string | null,
) {
  const {
    rows: [window],
  } = await sql.query<{
    opens_at: Date | null;
    retry: number;
    reason: 'cooldown' | 'hourly' | 'daily';
  }>(
    `WITH moment AS (SELECT clock_timestamp() AS t),
     recent AS (
       SELECT e.* FROM phone_otp_send_events e CROSS JOIN moment m
       WHERE e.created_at > m.t - interval '24 hours'
         AND (e.user_id=$1 OR e.destination_digest=$2 OR e.ip_digest=$3)
     ), limits AS (
       SELECT
         max(created_at + interval '${phoneOtpResendMinutes} minute')
           FILTER (WHERE user_id=$1 OR destination_digest=$2) AS cooldown,
         (array_agg(created_at ORDER BY created_at DESC) FILTER (WHERE user_id=$1))[5]
           + interval '1 hour' AS account_limit,
         greatest(
           (array_agg(created_at ORDER BY created_at DESC) FILTER (WHERE destination_digest=$2))[5],
           (array_agg(created_at ORDER BY created_at DESC) FILTER (WHERE ip_digest=$3))[5]
         ) + interval '24 hours' AS daily_limit
       FROM recent
     ), availability AS (
       SELECT greatest(cooldown, account_limit, daily_limit) AS opens_at,
         CASE WHEN daily_limit=greatest(daily_limit,cooldown,account_limit) THEN 'daily'
              WHEN account_limit=greatest(account_limit,cooldown) THEN 'hourly'
              ELSE 'cooldown' END AS reason
       FROM limits
     )
     SELECT opens_at, reason, ceil(greatest(0,extract(epoch FROM opens_at-t)))::integer AS retry
     FROM availability CROSS JOIN moment`,
    [userId, digest, ipDigest],
  );
  return window!;
}

export async function phoneSignInResendAfter(
  sql: Sql,
  digest: string,
  createdAt: Date,
) {
  const { opens_at } = await phoneOtpSendWindow(sql, null, digest, null);
  return new Date(
    Math.max(
      createdAt.getTime() + phoneOtpResendMinutes * 60_000,
      opens_at?.getTime() ?? 0,
    ),
  ).toISOString();
}

export async function reservePhoneOtpSend(
  sql: Sql,
  userId: string | null,
  destination: string,
  trustedIp: string,
) {
  parse(smsPhoneSchema, destination);
  const cfg = loadConfig();
  if (!cfg.PHONE_OTP_PEPPER) {
    // The local file fixture never sends a real SMS. The legacy webhook does.
    if (!cfg.VERIFICATION_GATEWAY_URL) return;
    throw new ServiceUnavailableException('SMS rate limiter unavailable');
  }
  const pepper = Buffer.from(cfg.PHONE_OTP_PEPPER, 'base64url');
  const digest = phoneOtpDestinationDigest(pepper, destination);
  const ipDigest = createHmac('sha256', pepper)
    .update(JSON.stringify(['raui.phone-otp.ip.v1', trustedIp]))
    .digest('hex');
  // Every sender takes these locks in the same order within its allocation transaction.
  await lockPhoneOtpDestination(sql, digest);
  const blocked = await phoneOtpLockRemaining(sql, digest);
  if (blocked) throw phoneOtpLocked(blocked);
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'phone-otp-ip:' + ipDigest,
  ]);
  const { retry, reason } = await phoneOtpSendWindow(
    sql,
    userId,
    digest,
    ipDigest,
  );
  if (retry > 0)
    throw new HttpException(
      {
        code: 'phone_otp_rate_limited',
        limitReason: reason,
        retryAfterSeconds: retry,
        message: 'Phone verification temporarily unavailable',
      },
      429,
    );
  await sql.query(
    'INSERT INTO phone_otp_send_events(id,user_id,destination_digest,ip_digest,created_at) VALUES($1,$2,$3,$4,clock_timestamp())',
    [randomUUID(), userId, digest, ipDigest],
  );
}
@Injectable()
export class PhoneOtpService {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly delivery: PhoneOtpDelivery,
  ) {}
  async capabilities(actor: Actor) {
    await this.db.transaction((sql) => lockPhoneOtpActor(sql, actor));
    return {
      numericOtp: phoneOtpCapability(loadConfig()),
      legacyToken: {
        available: loadConfig().PHONE_LEGACY_TOKEN_ENABLED === 'true',
      },
    };
  }
  private async keyLock(sql: Sql, actor: Actor, key: string) {
    await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      actor.id + ':' + scope + ':' + key,
    ]);
    await lockPhoneOtpActor(sql, actor);
  }
  async request(
    actor: Actor,
    body: unknown,
    key: unknown,
    trustedIp: string,
  ): Promise<PhoneOtpRequestResult> {
    const input = parse(phoneOtpRequestSchema, body),
      normalized = parse(phoneOtpKeySchema, key);
    const cfg = loadConfig();
    if (!phoneOtpCapability(cfg).available)
      throw new ServiceUnavailableException({
        code: 'phone_otp_unavailable',
        message: 'Phone verification unavailable',
      });
    const fingerprint = hash(JSON.stringify(input));
    let code: string | undefined;
    const allocation = await this.db.transaction(async (sql) => {
      await this.keyLock(sql, actor, normalized);
      const prior = (
        await sql.query<{
          request_hash: string;
          response: PhoneOtpRequestResult;
        }>(
          'SELECT request_hash,response FROM idempotency_records WHERE actor_id=$1 AND scope=$2 AND key=$3',
          [actor.id, scope, normalized],
        )
      ).rows[0];
      if (prior) {
        if (prior.request_hash !== fingerprint)
          throw new ConflictException(
            'Idempotency key reused with another payload',
          );
        return prior.response;
      }
      await guardLoginPhoneChange(sql, actor.id, input.phone);
      await reservePhoneOtpSend(sql, actor.id, input.phone, trustedIp);
      await invalidatePhoneChallenges(sql, actor.id);
      const id = randomUUID();
      code = smsChallengeCode(id);
      const digest = phoneOtpDigest(
        Buffer.from(cfg.PHONE_OTP_PEPPER!, 'base64url'),
        id,
        actor.id,
        input.phone,
        code,
      );
      const row = (
        await sql.query<{ expires_at: Date; created_at: Date }>(
          `INSERT INTO phone_otp_challenges(id,user_id,destination,code_digest,created_at,expires_at)
 SELECT $1,$2,$3,$4,t,t+interval '${phoneOtpValidityMinutes} minutes' FROM (SELECT clock_timestamp() t) m RETURNING expires_at,created_at`,
          [id, actor.id, input.phone, digest],
        )
      ).rows[0]!;
      const result: PhoneOtpRequestResult = {
        challengeId: id,
        expiresAt: row.expires_at.toISOString(),
        resendAfter: phoneOtpResendAfter(row.created_at),
        delivery: 'unknown',
      };
      if (
        await enqueueNotificoreSms(sql, {
          version: 1,
          challengeId: id,
          destination: input.phone,
          expiresAt: result.expiresAt,
        })
      ) {
        result.deliveryStatus = true;
        code = undefined;
      }
      await sql.query(
        'INSERT INTO idempotency_records(actor_id,scope,key,request_hash,response) VALUES($1,$2,$3,$4,$5)',
        [actor.id, scope, normalized, fingerprint, JSON.stringify(result)],
      );
      await this.audit.record(
        sql,
        actor.id,
        'auth.phone_otp.requested',
        'phone_otp',
        id,
      );
      return result;
    });
    if (!code) return allocation;
    const claimed = await this.db.transaction(async (sql) => {
      await this.keyLock(sql, actor, normalized);
      return (
        (
          await sql.query(
            `UPDATE phone_otp_challenges SET dispatch_state='unknown' WHERE id=$1 AND user_id=$2 AND dispatch_state='pending' AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>clock_timestamp() RETURNING id`,
            [allocation.challengeId, actor.id],
          )
        ).rowCount === 1
      );
    });
    if (!claimed) return allocation;
    let delivery: PhoneOtpDispatch = 'unknown';
    try {
      delivery = await this.delivery.send({
        version: 1,
        challengeId: allocation.challengeId,
        destination: input.phone,
        code,
        expiresAt: allocation.expiresAt,
      });
    } catch {
      /* Do not leak provider error. */
    }
    code = undefined;
    const result = { ...allocation, delivery };
    await this.db.transaction(async (sql) => {
      await this.keyLock(sql, actor, normalized);
      await sql.query(
        'UPDATE phone_otp_challenges SET dispatch_state=$2 WHERE id=$1',
        [allocation.challengeId, delivery],
      );
      await sql.query(
        'UPDATE idempotency_records SET response=$4 WHERE actor_id=$1 AND scope=$2 AND key=$3',
        [actor.id, scope, normalized, JSON.stringify(result)],
      );
    });
    return result;
  }
  async deliveryStatus(actor: Actor, challengeId: unknown) {
    const id = parse(uuid, challengeId);
    const [owned] = await this.db.rows<{ id: string }>(
      'SELECT id FROM phone_otp_challenges WHERE id=$1 AND user_id=$2',
      [id, actor.id],
    );
    const result = owned && (await readSmsDelivery(this.db.pool, id));
    if (!result) throw new NotFoundException('SMS delivery status unavailable');
    return result;
  }
  async confirm(actor: Actor, body: unknown): Promise<{ verified: true }> {
    const input = parse(phoneOtpConfirmSchema, body);
    const cfg = loadConfig();
    if (!phoneOtpCapability(cfg).available)
      throw new ServiceUnavailableException({
        code: 'phone_otp_unavailable',
        message: 'Phone verification unavailable',
      });
    const outcome = await this.db.transaction(async (sql) => {
      await lockPhoneOtpActor(sql, actor);
      const row = (
        await sql.query<{
          destination: string;
          code_digest: string;
          attempts: number;
        }>(
          'SELECT destination,code_digest,attempts FROM phone_otp_challenges WHERE id=$1 AND user_id=$2',
          [input.challengeId, actor.id],
        )
      ).rows[0];
      if (!row) return 'invalid';
      const pepper = Buffer.from(cfg.PHONE_OTP_PEPPER!, 'base64url');
      const destination = phoneOtpDestinationDigest(pepper, row.destination);
      await lockPhoneOtpDestination(sql, destination);
      const blocked = await phoneOtpLockRemaining(sql, destination);
      if (blocked) return blocked;
      await sql.query(
        'SELECT id FROM phone_otp_challenges WHERE id=$1 FOR UPDATE',
        [input.challengeId],
      );
      const eligible = await sql.query(
        'SELECT id FROM phone_otp_challenges WHERE id=$1 AND used_at IS NULL AND invalidated_at IS NULL AND attempts<$2 AND expires_at>clock_timestamp()',
        [input.challengeId, phoneOtpMaxAttempts],
      );
      if (!eligible.rowCount) return 'invalid';
      const expected = Buffer.from(
          phoneOtpDigest(
            pepper,
            input.challengeId,
            actor.id,
            row.destination,
            input.code,
          ),
          'hex',
        ),
        actual = Buffer.from(row.code_digest, 'hex');
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        const exhausted = row.attempts + 1 >= phoneOtpMaxAttempts;
        await sql.query(
          'UPDATE phone_otp_challenges SET attempts=attempts+1,invalidated_at=CASE WHEN $2 THEN clock_timestamp() ELSE invalidated_at END WHERE id=$1',
          [input.challengeId, exhausted],
        );
        return (
          (await recordPhoneOtpFailure(sql, destination, exhausted)) ||
          'invalid'
        );
      }
      await guardLoginPhoneChange(sql, actor.id, row.destination);
      await sql.query('SAVEPOINT phone_otp_contact');
      try {
        await sql.query(
          'UPDATE users SET phone=$2,phone_verified_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1',
          [actor.id, row.destination],
        );
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error;
        await sql.query('ROLLBACK TO SAVEPOINT phone_otp_contact');
        await sql.query(
          'UPDATE phone_otp_challenges SET invalidated_at=clock_timestamp() WHERE id=$1',
          [input.challengeId],
        );
        return 'conflict';
      }
      await sql.query('RELEASE SAVEPOINT phone_otp_contact');
      await sql.query(
        'UPDATE phone_otp_challenges SET used_at=clock_timestamp() WHERE id=$1',
        [input.challengeId],
      );
      await invalidatePhoneChallenges(sql, actor.id);
      await this.audit.record(
        sql,
        actor.id,
        'auth.phone_otp.confirmed',
        'phone_otp',
        input.challengeId,
      );
      return 'verified';
    });
    if (typeof outcome === 'number') throw phoneOtpLocked(outcome);
    if (outcome === 'conflict')
      throw new ConflictException({
        code: 'phone_otp_contact_unavailable',
        message: 'Phone contact unavailable',
      });
    if (outcome !== 'verified')
      throw new BadRequestException({
        code: 'phone_otp_invalid',
        message: 'Invalid or expired code',
      });
    return { verified: true };
  }
}
