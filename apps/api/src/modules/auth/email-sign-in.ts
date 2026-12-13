import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hash, parse, passwordHash, token, uuid } from '../../common/security';
import { loadConfig } from '../../config';
import { Database, type Sql } from '../database/database';
import { Audit } from '../audit/audit';
import {
  emailSignInAvailable,
  EmailSignInDelivery,
} from './email-sign-in-delivery';
import {
  signupAcceptanceSchema,
  recordSignupAcceptance,
} from './registration-acceptance';
import { phoneOtpKeySchema } from './phone-otp';
import { SmtpServiceUnavailable } from './reset-smtp';
import {
  type Challenge,
  consumeEmailCode,
  digest,
  lockDestination,
  receipt,
  replay,
  retryDelay,
} from './email-otp';
export { emailOtpReceiptSchema as emailSignInRequestResultSchema } from './email-otp';

export const emailSignInRequestSchema = z.strictObject({
  email: z
    .string()
    .trim()
    .pipe(z.email().max(254))
    .transform((v) => v.toLowerCase()),
  browserKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const emailSignInConfirmSchema = emailSignInRequestSchema.extend({
  challengeId: uuid,
  code: z.string().regex(/^[0-9]{6}$/),
  registrationRole: z
    .enum(['buyer', 'owner', 'agent', 'agency', 'developer'])
    .optional(),
  existingOnly: z.literal(true).optional(),
  acceptance: signupAcceptanceSchema.optional(),
  displayName: z
    .string()
    .trim()
    .max(100)
    .refine(
      (value) => (value.match(/\p{L}/gu)?.length ?? 0) >= 2,
      'Введите имя, в котором есть хотя бы две буквы.',
    )
    .optional(),
});
function signingKey() {
  const cfg = loadConfig();
  if (!emailSignInAvailable(cfg))
    throw new ServiceUnavailableException('Email sign-in unavailable');
  return Buffer.from(cfg.EMAIL_SIGN_IN_PEPPER!, 'base64url');
}
const eligible = `u.active AND u.email_verified_at IS NOT NULL AND u.registration_approval_state IN ('approved','pending')
  AND u.role IN ('buyer','owner','agent','agency','developer') AND NOT EXISTS(SELECT FROM staff_permission_grants g WHERE g.user_id=u.id)`;
@Injectable()
export class EmailSignInService {
  private readonly logger = new Logger(EmailSignInService.name);
  constructor(
    private readonly db: Database,
    private readonly mail: EmailSignInDelivery,
    private readonly audit: Audit,
  ) {}
  async request(body: unknown, key: unknown) {
    const { email, browserKey } = parse(emailSignInRequestSchema, body),
      request = hash(parse(phoneOtpKeySchema, key));
    const secret = signingKey(),
      dest = digest(secret, 'address', email),
      browser = hash(browserKey);
    const allocation = await this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'email-sign-in-key:' + browser + ':' + request,
      ]);
      await lockDestination(sql, dest);
      const [prior] = await this.db.rows<Challenge>(
        'SELECT id,destination_digest,created_at,expires_at,dispatch_state FROM email_sign_in_challenges WHERE browser_digest=$1 AND request_digest=$2',
        [browser, request],
        sql,
      );
      if (prior) {
        if (prior.destination_digest !== dest)
          throw new ConflictException(
            'Idempotency key reused with another payload',
          );
        return { row: prior, code: null };
      }
      const retryAfterSeconds = await retryDelay(sql, dest);
      if (retryAfterSeconds > 0)
        throw new HttpException(
          {
            code: 'email_sign_in_rate_limited',
            message: 'Try again later',
            retryAfterSeconds,
          },
          429,
        );
      // Lock the account before writing challenges: credential updates follow
      // the same order through the trigger, including writes by older clients.
      const [user] = await this.db.rows<{ id: string }>(
        'SELECT id FROM users WHERE email=$1 FOR UPDATE',
        [email],
        sql,
      );
      const [identity] = await this.db.rows<{ allowed: boolean }>(
        `SELECT ${eligible} AS allowed FROM users u WHERE u.id=$1`,
        [user?.id ?? null],
        sql,
      );
      await sql.query(
        'UPDATE email_sign_in_challenges SET used_at=clock_timestamp() WHERE browser_digest=$1 AND destination_digest=$2 AND used_at IS NULL',
        [browser, dest],
      );
      const id = randomUUID(),
        code = randomInt(1000000).toString().padStart(6, '0');
      const [row] = await this.db.rows<Challenge>(
        `INSERT INTO email_sign_in_challenges(id,user_id,destination_digest,browser_digest,request_digest,code_digest,eligible_at_request,created_at,expires_at)
        SELECT $1,$2,$3,$4,$5,$6,$7,t,t+interval '1 hour' FROM (SELECT clock_timestamp() t) stamp RETURNING id,destination_digest,created_at,expires_at,dispatch_state`,
        [
          id,
          user?.id ?? null,
          dest,
          browser,
          request,
          digest(secret, 'code', id, browser, dest, code),
          identity?.allowed ?? true,
        ],
        sql,
      );
      return { row: row!, code };
    });
    if (allocation.code === null) return replay(this.db, allocation.row);
    try {
      await this.mail.send(email, allocation.code);
    } catch (error) {
      if (error instanceof SmtpServiceUnavailable) {
        await this.db.pool.query(
          "UPDATE email_sign_in_challenges SET dispatch_state='unavailable', used_at=coalesce(used_at,clock_timestamp()) WHERE id=$1",
          [allocation.row.id],
        );
        this.logger.warn('email_sign_in_smtp_unavailable');
        throw new ServiceUnavailableException('Email sign-in unavailable');
      }
      // A lost DATA acknowledgement can follow acceptance.
    }
    await this.db.pool.query(
      "UPDATE email_sign_in_challenges SET dispatch_state='receipt' WHERE id=$1",
      [allocation.row.id],
    );
    return receipt(allocation.row);
  }
  async confirm<T>(
    body: unknown,
    issue: (sql: Sql, userId: string) => Promise<T>,
  ): Promise<T> {
    const {
      email,
      browserKey,
      challengeId,
      code,
      registrationRole,
      existingOnly,
      acceptance,
      displayName,
    } = parse(emailSignInConfirmSchema, body);
    const secret = signingKey(),
      dest = digest(secret, 'address', email),
      browser = hash(browserKey);
    const session = await this.db.transaction(async (sql) => {
      await lockDestination(sql, dest);
      const [user] = await this.db.rows<{ id: string }>(
        'SELECT id FROM users WHERE email=$1 FOR UPDATE',
        [email],
        sql,
      );
      const challenge = await consumeEmailCode(
        this.db,
        sql,
        challengeId,
        browser,
        dest,
        digest(secret, 'code', challengeId, browser, dest, code),
      );
      if (!challenge?.eligible_at_request) return null;
      if (challenge.user_id) {
        if (user?.id !== challenge.user_id) return null;
        const current = await sql.query(
          `SELECT 1 FROM users u WHERE u.id=$1 AND ${eligible}`,
          [user.id],
        );
        return current.rowCount ? issue(sql, user.id) : null;
      }
      if (existingOnly || user) return null;
      // Roll back consumption of this proven code until the new user accepts.
      if (!acceptance)
        throw new HttpException(
          {
            code: 'registration_acceptance_required',
            message: 'Registration documents must be confirmed',
          },
          428,
        );
      if (!displayName)
        throw new BadRequestException('Укажите имя, чтобы создать аккаунт.');
      // The new user signs in by code and can choose a password in their cabinet.
      const {
        rows: [created],
      } = await sql.query<{ id: string }>(
        `INSERT INTO users(email,display_name,password_hash,role,email_verified_at,registration_approval_state)
        VALUES($1,$4,$2,$3,clock_timestamp(),'pending') ON CONFLICT(email) DO NOTHING RETURNING id`,
        [
          email,
          await passwordHash(token()),
          registrationRole ?? 'buyer',
          displayName,
        ],
      );
      if (!created) return null;
      await recordSignupAcceptance(sql, created.id, acceptance);
      await sql.query(
        'INSERT INTO registration_approval_requests(user_id) VALUES($1)',
        [created.id],
      );
      if (loadConfig().REGISTRATION_AUTO_APPROVE_EMAIL === 'true')
        await sql.query('SELECT approve_registration_by_email($1)', [
          created.id,
        ]);
      await this.audit.record(
        sql,
        created.id,
        'auth.registered',
        'user',
        created.id,
      );
      return issue(sql, created.id);
    });
    if (!session) throw new UnauthorizedException('Invalid or expired code');
    return session;
  }
}
