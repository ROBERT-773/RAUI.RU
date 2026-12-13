import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  HttpException,
  Injectable,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  hash,
  parse,
  uuid,
} from '../../common/security';
import { loadConfig } from '../../config';
import { Audit } from '../audit/audit';
import { Database, type Sql } from '../database/database';
import { checkEmailActor } from './email-change';
import {
  type Challenge,
  consumeEmailCode,
  digest,
  lockDestination,
  receipt,
  replay,
  retryDelay,
} from './email-otp';
import {
  EmailSignInDelivery,
  emailVerificationOtpAvailable,
} from './email-sign-in-delivery';
import { lockPhoneOtpActor, phoneOtpKeySchema } from './phone-otp';

export const emailVerificationRequest = z.strictObject({
  expectedUserId: uuid,
});
export const emailVerificationProof = z.strictObject({
  challengeId: uuid,
  code: z.string().regex(/^[0-9]{6}$/),
});

export async function markEmailVerified(sql: Sql, userId: string) {
  await sql.query(
    'UPDATE users SET email_verified_at=now(),updated_at=now() WHERE id=$1',
    [userId],
  );
  if (loadConfig().REGISTRATION_AUTO_APPROVE_EMAIL === 'true')
    await sql.query('SELECT approve_registration_by_email($1)', [userId]);
}

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly mail: EmailSignInDelivery,
  ) {}

  private async lockCurrentAddress(sql: Sql, actor: Actor) {
    const cfg = loadConfig();
    if (!emailVerificationOtpAvailable(cfg))
      throw new ServiceUnavailableException(
        'Email verification code unavailable',
      );
    const secret = Buffer.from(cfg.EMAIL_SIGN_IN_PEPPER!, 'base64url');
    // Match the sign-in lock order. Re-read the address after waiting for
    // both account and session locks, before allocating or consuming a code.
    const [snapshot] = await this.db.rows<{ email: string }>(
      'SELECT email FROM users WHERE id=$1',
      [actor.id],
      sql,
    );
    if (!snapshot) throw new UnauthorizedException();
    if (!snapshot.email) throw new ConflictException('Email required');
    const email = snapshot.email.toLowerCase();
    const dest = digest(secret, 'address', email);
    await lockDestination(sql, dest);
    await lockPhoneOtpActor(sql, actor);
    const current = await sql.query(
      'SELECT 1 FROM users WHERE id=$1 AND email=$2 AND email_verified_at IS NULL',
      [actor.id, snapshot.email],
    );
    if (!current.rowCount)
      throw new ConflictException('Email changed or already verified');

    // A public login uses a client nonce. A verification uses an unforgeable
    // session binding, a distinct proof domain and no sign-in eligibility.
    const browser = digest(
      secret,
      'verify-current-email',
      actor.id,
      actor.session_id,
    );
    const proof = (id: string, code: string) =>
      digest(secret, 'verify-current-email-code', id, browser, dest, code);
    return { email, dest, browser, proof };
  }

  async request(actor: Actor, body: unknown, key: unknown) {
    checkEmailActor(
      actor,
      parse(emailVerificationRequest, body).expectedUserId,
    );
    const request = hash(parse(phoneOtpKeySchema, key));
    const allocation = await this.db.transaction(async (sql) => {
      const { email, dest, browser, proof } = await this.lockCurrentAddress(
        sql,
        actor,
      );
      const [prior] = await this.db.rows<Challenge>(
        `SELECT id,destination_digest,created_at,expires_at,dispatch_state
           FROM email_sign_in_challenges WHERE browser_digest=$1 AND request_digest=$2 AND user_id=$3`,
        [browser, request, actor.id],
        sql,
      );
      if (prior) {
        if (prior.destination_digest !== dest)
          throw new ConflictException(
            'Idempotency key reused for another email',
          );
        return { row: prior, code: null, email };
      }
      const retryAfterSeconds = await retryDelay(sql, dest);
      if (retryAfterSeconds > 0)
        throw new HttpException(
          {
            code: 'email_verification_rate_limited',
            message: 'Try again later',
            retryAfterSeconds,
          },
          429,
        );
      await sql.query(
        `UPDATE email_sign_in_challenges SET used_at=clock_timestamp()
           WHERE browser_digest=$1 AND user_id=$2 AND used_at IS NULL`,
        [browser, actor.id],
      );
      const id = randomUUID();
      const code = randomInt(1000000).toString().padStart(6, '0');
      const [row] = await this.db.rows<Challenge>(
        `INSERT INTO email_sign_in_challenges
          (id,user_id,destination_digest,browser_digest,request_digest,code_digest,eligible_at_request,created_at,expires_at)
         SELECT $1,$2,$3,$4,$5,$6,false,t,t+interval '10 minutes' FROM (SELECT clock_timestamp() t) stamp
         RETURNING id,destination_digest,created_at,expires_at,dispatch_state`,
        [id, actor.id, dest, browser, request, proof(id, code)],
        sql,
      );
      return { row: row!, code, email };
    });
    const { row, code, email } = allocation;
    if (code === null) return replay(this.db, row);
    try {
      await this.mail.send(email, code, 'verify-current-email');
    } catch {
      await this.db.pool.query(
        `UPDATE email_sign_in_challenges SET dispatch_state='unavailable',
           used_at=coalesce(used_at,clock_timestamp()) WHERE id=$1`,
        [row.id],
      );
      throw new ServiceUnavailableException(
        'Email verification code unavailable',
      );
    }
    await this.db.pool.query(
      "UPDATE email_sign_in_challenges SET dispatch_state='receipt' WHERE id=$1",
      [row.id],
    );
    return receipt(row);
  }

  async confirm(actor: Actor, body: unknown) {
    const { challengeId, code } = parse(emailVerificationProof, body);
    const verified = await this.db.transaction(async (sql) => {
      const { dest, browser, proof } = await this.lockCurrentAddress(
        sql,
        actor,
      );
      const challenge = await consumeEmailCode(
        this.db,
        sql,
        challengeId,
        browser,
        dest,
        proof(challengeId, code),
      );
      if (challenge?.user_id !== actor.id || challenge.eligible_at_request)
        return false;
      await markEmailVerified(sql, actor.id);
      await this.audit.record(
        sql,
        actor.id,
        'auth.email.confirmed',
        'user',
        actor.id,
      );
      return true;
    });
    if (!verified) throw new BadRequestException('Invalid or expired code');
    return { verified: true };
  }
}

@Controller('v1/auth/verification/email')
export class EmailVerificationController {
  constructor(private readonly verification: EmailVerificationService) {}

  @Get('capabilities')
  @Header('Cache-Control', 'no-store')
  capabilities() {
    return { otpAvailable: emailVerificationOtpAvailable() };
  }

  @Post('otp')
  @Header('Cache-Control', 'no-store')
  request(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.verification.request(actor, body, key);
  }

  @Post('otp/confirm')
  @Header('Cache-Control', 'no-store')
  confirm(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.verification.confirm(actor, body);
  }
}
