import {
  Body,
  ConflictException,
  Controller,
  Header,
  Headers,
  HttpException,
  Injectable,
  Logger,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  hash,
  parse,
  passwordHash,
  Public,
  trustedRequestIp,
} from '../../common/security';
import {
  loadConfig,
  notificoreSmsConfig,
  phoneOtpCapability,
} from '../../config';
import { Audit } from '../audit/audit';
import { Database, type Sql } from '../database/database';
import { hasStaffAccess } from './email-change';
import {
  lockPhoneOtpDestination,
  phoneOtpDestinationDigest,
  phoneOtpKeySchema,
  phoneOtpLockRemaining,
  recordPhoneOtpFailure,
  reservePhoneOtpSend,
} from './phone-otp';
import { PhoneOtpDelivery } from './phone-otp-delivery';
import { enqueueNotificoreSms, smsChallengeCode } from './notificore-outbox';
import { sendPasswordRecoveryCodeSmtp, SMTP_DEADLINE_MS } from './reset-smtp';

const secretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const email = z
  .string()
  .trim()
  .pipe(z.email().max(254))
  .transform((text) => text.toLowerCase());
const phone = z.string().regex(/^\+7[0-9]{10}$/);
export const recoveryCodeRequest = z.discriminatedUnion('channel', [
  z.strictObject({
    channel: z.literal('email'),
    destination: email,
    browserKey: secretSchema,
  }),
  z.strictObject({
    channel: z.literal('phone'),
    destination: phone,
    browserKey: secretSchema,
  }),
]);
export const recoveryCodeConfirmation = z.strictObject({
  challengeId: z.uuid(),
  browserKey: secretSchema,
  code: z.string().regex(/^[0-9]{6}$/),
});
export const recoveryCodePassword = z.strictObject({
  resetToken: secretSchema,
  browserKey: secretSchema,
  password: z.string().min(8).max(128),
});

const eligible = `u.active AND u.registration_approval_state IN ('pending','approved') AND NOT (${hasStaffAccess})`;
type Channel = z.infer<typeof recoveryCodeRequest>['channel'];
type Challenge = {
  id: string;
  channel: Channel;
  destination_digest: string;
  code_digest: string;
  credential_digest: string | null;
  user_id: string | null;
  created_at: Date;
  expires_at: Date;
  failed_attempts: number;
  grant_digest: string | null;
};

function pepper(cfg = loadConfig()) {
  const secret = cfg.EMAIL_SIGN_IN_PEPPER ?? cfg.PHONE_OTP_PEPPER;
  return secret ? Buffer.from(secret, 'base64url') : null;
}

export function passwordRecoveryCodeCapabilities(cfg = loadConfig()) {
  const canDigest = pepper(cfg) !== null;
  return {
    emailAvailable:
      canDigest &&
      cfg.RESET_SMTP_ENABLED === 'true' &&
      Boolean(cfg.RESET_SMTP_PASSWORD),
    smsAvailable: canDigest && phoneOtpCapability(cfg).available,
  };
}

function digest(secret: Buffer, ...parts: string[]) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['raui.password-recovery.v1', ...parts]))
    .digest('hex');
}

function equalHash(left: string, right: string) {
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function receipt(row: Pick<Challenge, 'id' | 'expires_at' | 'created_at'>) {
  return {
    challengeId: row.id,
    expiresAt: row.expires_at.toISOString(),
    resendAfter: new Date(row.created_at.getTime() + 60_000).toISOString(),
  };
}

function throttled(seconds: number, locked: boolean) {
  return new HttpException(
    {
      code: locked
        ? 'password_recovery_locked'
        : 'password_recovery_rate_limited',
      message: locked
        ? 'Слишком много попыток. Попробуйте через 15 минут.'
        : 'Код недавно запрашивали. Попробуйте позже.',
      retryAfterSeconds: seconds,
    },
    429,
  );
}

function invalid(code: 'invalid' | 'expired') {
  return new HttpException(
    {
      code:
        code === 'invalid'
          ? 'password_recovery_invalid_code'
          : 'password_recovery_expired',
      message:
        code === 'invalid'
          ? 'Неверный код.'
          : 'Срок действия истёк. Запросите новый код.',
    },
    400,
  );
}

async function lockDestination(sql: Sql, destination: string) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'password-recovery:' + destination,
  ]);
}

async function activeBlock(sql: Sql, destination: string) {
  const result = await sql.query<{ retry: number }>(
    `SELECT ceil(extract(epoch FROM locked_until-clock_timestamp()))::int AS retry
     FROM password_recovery_codes WHERE destination_digest=$1 AND locked_until>clock_timestamp()
     ORDER BY locked_until DESC LIMIT 1`,
    [destination],
  );
  return result.rows[0]?.retry ?? 0;
}

export abstract class PasswordRecoveryMail {
  abstract send(destination: string, code: string): Promise<void>;
}

@Injectable()
export class ConfiguredPasswordRecoveryMail extends PasswordRecoveryMail {
  async send(destination: string, code: string) {
    const config = loadConfig();
    if (!passwordRecoveryCodeCapabilities(config).emailAvailable)
      throw new ServiceUnavailableException('Recovery email unavailable');
    await sendPasswordRecoveryCodeSmtp(
      destination,
      code,
      config.RESET_SMTP_PASSWORD!,
    );
  }
}

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);

  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly mail: PasswordRecoveryMail,
    private readonly sms: PhoneOtpDelivery,
  ) {}

  async request(body: unknown, key: unknown, ip: string) {
    const { channel, destination, browserKey } = parse(
      recoveryCodeRequest,
      body,
    );
    const request = hash(parse(phoneOtpKeySchema, key));
    const config = loadConfig();
    const secret = pepper(config);
    const availability = passwordRecoveryCodeCapabilities(config);
    if (
      !secret ||
      (channel === 'phone'
        ? !availability.smsAvailable
        : !availability.emailAvailable)
    )
      throw new ServiceUnavailableException('Recovery delivery unavailable');
    const browser = hash(browserKey);
    const dest = digest(secret, 'destination', channel, destination);
    const smsDestination =
      channel === 'phone'
        ? phoneOtpDestinationDigest(
            Buffer.from(config.PHONE_OTP_PEPPER!, 'base64url'),
            destination,
          )
        : null;
    const asyncSms =
      channel === 'phone' && Boolean(notificoreSmsConfig(config));
    const id = randomUUID();
    const code = asyncSms
      ? smsChallengeCode(id)
      : String(randomInt(1_000_000)).padStart(6, '0');
    const started = performance.now();

    const result = await this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'password-recovery-request:' + browser + ':' + request,
      ]);
      await lockDestination(sql, dest);
      const [prior] = await this.db.rows<Challenge>(
        `SELECT id, created_at, expires_at, destination_digest
         FROM password_recovery_codes WHERE browser_digest=$1 AND request_digest=$2`,
        [browser, request],
        sql,
      );
      if (prior) {
        if (prior.destination_digest !== dest)
          throw new ConflictException('Request key conflict');
        return { row: prior, send: false };
      }
      const blocked = await activeBlock(sql, dest);
      if (blocked > 0) throw throttled(blocked, true);

      const contact =
        channel === 'phone'
          ? 'u.phone=$1 AND u.phone_verified_at IS NOT NULL'
          : 'u.email=$1 AND u.email_verified_at IS NOT NULL';
      const [user] = await this.db.rows<{ id: string; password_hash: string }>(
        `SELECT u.id,u.password_hash FROM users u WHERE ${contact} AND ${eligible}`,
        [destination],
        sql,
      );
      if (channel === 'phone') {
        await reservePhoneOtpSend(sql, null, destination, ip);
      } else {
        const [window] = await this.db.rows<{ retry: number }>(
          `WITH moment AS MATERIALIZED (SELECT clock_timestamp() AS t), events AS (
             SELECT max(created_at) AS recent,min(created_at) AS first,count(*) AS total
             FROM password_recovery_codes,moment WHERE destination_digest=$1 AND created_at>t-interval '24 hours'
           )
           SELECT ceil(extract(epoch FROM greatest(t,recent+interval '60 seconds',
             CASE WHEN total>=5 THEN first+interval '24 hours' END)-t))::int AS retry FROM moment,events`,
          [dest],
          sql,
        );
        if (window!.retry > 0) throw throttled(window!.retry, false);
      }
      await sql.query(
        `DELETE FROM password_recovery_codes WHERE id IN (
           SELECT id FROM password_recovery_codes WHERE created_at<clock_timestamp()-interval '2 days' LIMIT 20
         )`,
      );
      const [row] = await this.db.rows<Challenge>(
        `WITH moment AS MATERIALIZED (SELECT clock_timestamp() AS t)
         INSERT INTO password_recovery_codes
           (id,channel,destination_digest,browser_digest,request_digest,code_digest,user_id,credential_digest,sms_destination_digest,created_at,expires_at)
         SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,t,t+interval '15 minutes' FROM moment
         RETURNING id,created_at,expires_at`,
        [
          id,
          channel,
          dest,
          browser,
          request,
          digest(secret, 'code', id, browser, code),
          user?.id ?? null,
          user ? hash(user.password_hash) : null,
          smsDestination,
        ],
        sql,
      );
      if (user && asyncSms)
        await enqueueNotificoreSms(sql, {
          version: 1,
          challengeId: id,
          destination,
          expiresAt: row!.expires_at.toISOString(),
        });
      return { row: row!, send: Boolean(user) && !asyncSms };
    });

    if (result.send) {
      try {
        if (channel === 'phone')
          await this.sms.send({
            version: 1,
            challengeId: id,
            destination,
            code,
            expiresAt: result.row.expires_at.toISOString(),
          });
        else await this.mail.send(destination, code);
      } catch {
        this.logger.warn('auth.password_recovery.delivery_failed');
      }
    }
    // Both real and generic receipts cover the bounded transport timeout.
    await delay(
      Math.max(
        0,
        (asyncSms ? 100 : SMTP_DEADLINE_MS + 100) -
          (performance.now() - started),
      ),
    );
    return receipt(result.row);
  }

  async verify(body: unknown) {
    const { challengeId, browserKey, code } = parse(
      recoveryCodeConfirmation,
      body,
    );
    const secret = pepper();
    if (!secret) throw new ServiceUnavailableException();
    const browser = hash(browserKey);
    // This high-entropy grant can be returned again after a lost response.
    // The database sees only its digest, and only the proof can reset a password.
    const resetToken = createHmac('sha256', secret)
      .update(
        JSON.stringify([
          'raui.password-recovery.grant.v1',
          challengeId,
          browser,
        ]),
      )
      .digest('base64url');
    const result = await this.db.transaction(async (sql) => {
      const [identity] = await this.db.rows<{
        destination_digest: string;
        sms_destination_digest: string | null;
      }>(
        'SELECT destination_digest,sms_destination_digest FROM password_recovery_codes WHERE id=$1 AND browser_digest=$2',
        [challengeId, browser],
        sql,
      );
      if (!identity) return 'expired' as const;
      await lockDestination(sql, identity.destination_digest);
      const blocked = await activeBlock(sql, identity.destination_digest);
      if (blocked > 0) return blocked;
      const smsDestination = identity.sms_destination_digest;
      if (smsDestination) {
        await lockPhoneOtpDestination(sql, smsDestination);
        const smsBlocked = await phoneOtpLockRemaining(sql, smsDestination);
        if (smsBlocked) return smsBlocked;
      }
      const [challenge] = await this.db.rows<Challenge>(
        `SELECT * FROM password_recovery_codes WHERE id=$1 AND browser_digest=$2
         AND failed_attempts<3 AND (
           (grant_digest IS NULL AND expires_at>clock_timestamp())
           OR (grant_expires_at>clock_timestamp() AND consumed_at IS NULL)
         ) FOR UPDATE`,
        [challengeId, browser],
        sql,
      );
      if (!challenge) return 'expired' as const;
      if (
        !challenge.user_id ||
        !equalHash(
          challenge.code_digest,
          digest(secret, 'code', challengeId, browser, code),
        )
      ) {
        const failed = challenge.failed_attempts + 1;
        await sql.query(
          `UPDATE password_recovery_codes SET failed_attempts=$2,
           locked_until=CASE WHEN $2=3 THEN clock_timestamp()+interval '15 minutes' END WHERE id=$1`,
          [challengeId, failed],
        );
        if (smsDestination) {
          const smsBlocked = await recordPhoneOtpFailure(
            sql,
            smsDestination,
            failed === 3,
          );
          if (smsBlocked) return smsBlocked;
        }
        return failed === 3 ? 900 : ('invalid' as const);
      }
      if (challenge.grant_digest)
        return equalHash(challenge.grant_digest, hash(resetToken))
          ? ('verified' as const)
          : ('expired' as const);
      await sql.query(
        `UPDATE password_recovery_codes SET grant_digest=$2,grant_expires_at=clock_timestamp()+interval '15 minutes'
         WHERE id=$1`,
        [challengeId, hash(resetToken)],
      );
      return 'verified' as const;
    });
    if (typeof result === 'number') throw throttled(result, true);
    if (result !== 'verified') throw invalid(result);
    return { resetToken };
  }

  async finish(body: unknown) {
    const { resetToken, browserKey, password } = parse(
      recoveryCodePassword,
      body,
    );
    const secret = pepper();
    if (!secret) throw new ServiceUnavailableException();
    const proof = [hash(resetToken), hash(browserKey)];
    const eligibleGrant = `grant_digest=$1 AND browser_digest=$2 AND grant_expires_at>clock_timestamp() AND consumed_at IS NULL`;
    const [available] = await this.db.rows<{ id: string }>(
      `SELECT id FROM password_recovery_codes WHERE ${eligibleGrant}`,
      proof,
    );
    if (!available) throw invalid('expired');
    const encoded = await passwordHash(password);
    await this.db.transaction(async (sql) => {
      const [challenge] = await this.db.rows<Challenge>(
        `SELECT * FROM password_recovery_codes WHERE ${eligibleGrant} FOR UPDATE`,
        proof,
        sql,
      );
      if (!challenge?.user_id) throw invalid('expired');
      const [user] = await this.db.rows<{
        email: string;
        phone: string | null;
        password_hash: string;
        email_ok: boolean;
        phone_ok: boolean;
      }>(
        `SELECT u.email,u.phone,u.password_hash,(u.email_verified_at IS NOT NULL) AS email_ok,
           (u.phone_verified_at IS NOT NULL) AS phone_ok
         FROM users u WHERE u.id=$1 AND ${eligible} FOR NO KEY UPDATE`,
        [challenge.user_id],
        sql,
      );
      const contact =
        challenge.channel === 'phone'
          ? user?.phone_ok
            ? user.phone
            : null
          : user?.email_ok
            ? user.email.toLowerCase()
            : null;
      if (
        !contact ||
        !user ||
        challenge.credential_digest !== hash(user.password_hash) ||
        !equalHash(
          challenge.destination_digest,
          digest(secret, 'destination', challenge.channel, contact),
        )
      )
        throw invalid('expired');
      const consumed = await sql.query(
        `UPDATE password_recovery_codes SET consumed_at=clock_timestamp() WHERE id=$1
         AND grant_expires_at>clock_timestamp() AND consumed_at IS NULL`,
        [challenge.id],
      );
      if (!consumed.rowCount) throw invalid('expired');
      await sql.query(
        'UPDATE users SET password_hash=$2,updated_at=clock_timestamp() WHERE id=$1',
        [challenge.user_id, encoded],
      );
      await sql.query(
        'UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',
        [challenge.user_id],
      );
      await sql.query(
        `UPDATE auth_challenges SET used_at=clock_timestamp() WHERE user_id=$1 AND purpose='reset' AND used_at IS NULL`,
        [challenge.user_id],
      );
      await this.audit.record(
        sql,
        challenge.user_id,
        'auth.reset.confirmed',
        'user',
        challenge.user_id,
      );
    });
    return { ok: true };
  }
}

@Controller('v1/auth/password-reset/code')
export class PasswordRecoveryController {
  constructor(private readonly recovery: PasswordRecoveryService) {}

  @Public()
  @Post()
  @Header('Cache-Control', 'no-store')
  request(
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withRetry(
      res,
      this.recovery.request(body, key, trustedRequestIp(req)),
    );
  }

  @Public()
  @Post('verify')
  @Header('Cache-Control', 'no-store')
  verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.withRetry(res, this.recovery.verify(body));
  }

  @Public()
  @Post('confirm')
  @Header('Cache-Control', 'no-store')
  confirm(@Body() body: unknown) {
    return this.recovery.finish(body);
  }

  private async withRetry<T>(res: Response, action: Promise<T>) {
    try {
      return await action;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const { retryAfterSeconds } = error.getResponse() as {
          retryAfterSeconds?: number;
        };
        if (retryAfterSeconds) res.setHeader('Retry-After', retryAfterSeconds);
      }
      throw error;
    }
  }
}
