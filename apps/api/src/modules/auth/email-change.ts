import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { hash, parse, token, type Actor } from '../../common/security';
import { loadConfig } from '../../config';
import type { Database, Sql } from '../database/database';
import type { Audit } from '../audit/audit';
import type { VerificationDelivery } from './delivery';
import { lockPhoneOtpActor } from './phone-otp';

export const hasStaffAccess =
  "u.role='admin' OR EXISTS (SELECT FROM staff_permission_grants g WHERE g.user_id=u.id)";
export const registrationEmailSchema = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const emailChangeSchema = z.strictObject({
  expectedUserId: z.uuid(),
  email: registrationEmailSchema,
  currentPassword: z.string().min(1).max(128).optional(),
});
export const pendingEmailActionSchema = z.strictObject({
  expectedUserId: z.uuid(),
  id: z.uuid(),
});
export const emailChangeConfirmSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const live =
  "purpose='email_change' AND used_at IS NULL AND expires_at>clock_timestamp()";
export const pendingEmailChangeSql = `(SELECT json_build_object('id',id,'email',destination,'expiresAt',expires_at,'resendAt',created_at+interval '60 seconds')
 FROM auth_challenges WHERE user_id=u.id AND ${live})`;

interface Pending {
  id: string;
  email: string;
  expiresAt: Date;
  resendAt: Date;
}
type DeliveryRequest =
  { email: string; authorize: (sql: Sql) => Promise<void> } | { id: string };
export function checkEmailActor(actor: Actor, expected: string) {
  if (actor.id !== expected) throw new ConflictException('Account changed');
}
export class RegistrationEmailChanges {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly delivery: VerificationDelivery,
  ) {}
  private async lockActor(sql: Sql, actor: Actor) {
    await lockPhoneOtpActor(sql, actor);
    const staff = await sql.query(
      `SELECT FROM users u WHERE u.id=$1 AND (${hasStaffAccess})`,
      [actor.id],
    );
    if (staff.rowCount) throw new ForbiddenException();
  }
  private async checkDeliveryLimit(sql: Sql, userId: string, email: string) {
    await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'registration-email:' + email,
    ]);
    const {
      rows: [limit],
    } = await sql.query<{ seconds: number }>(
      `WITH recent AS (
      SELECT created_at,user_id,destination FROM auth_challenges WHERE purpose='email_change'
        AND created_at>clock_timestamp()-interval '1 hour' AND (user_id=$1 OR destination=$2)
    ) SELECT ceil(extract(epoch FROM greatest(clock_timestamp(),max(created_at)+interval '60 seconds',
      CASE WHEN count(*) FILTER (WHERE user_id=$1)>=5 THEN min(created_at) FILTER(WHERE user_id=$1)+interval '1 hour' END,
      CASE WHEN count(*) FILTER (WHERE destination=$2)>=5 THEN min(created_at) FILTER(WHERE destination=$2)+interval '1 hour' END
    )-clock_timestamp()))::int AS seconds FROM recent`,
      [userId, email],
    );
    if (limit!.seconds > 0)
      throw new HttpException(
        {
          code: 'registration_email_rate_limited',
          message: 'Too many confirmation requests',
          retryAfterSeconds: limit!.seconds,
        },
        429,
      );
  }
  async send(actor: Actor, input: DeliveryRequest): Promise<Pending> {
    const secret = token();
    const pending = await this.db.transaction(async (sql) => {
      let email: string;
      if ('authorize' in input) {
        await input.authorize(sql);
        email = input.email;
      } else {
        await this.lockActor(sql, actor);
        const {
          rows: [current],
        } = await sql.query<{ destination: string }>(
          `SELECT destination FROM auth_challenges WHERE id=$1 AND user_id=$2 AND ${live} FOR UPDATE`,
          [input.id, actor.id],
        );
        if (!current)
          throw new ConflictException('Confirmation request changed');
        email = current.destination;
      }
      if (
        (await sql.query('SELECT 1 FROM users WHERE email=$1', [email]))
          .rowCount
      )
        throw new ConflictException('Email unavailable');
      await this.checkDeliveryLimit(sql, actor.id, email);
      await sql.query(
        "UPDATE auth_challenges SET used_at=clock_timestamp() WHERE user_id=$1 AND purpose='email_change' AND used_at IS NULL",
        [actor.id],
      );
      const {
        rows: [row],
      } = await sql.query<Pending>(
        `INSERT INTO auth_challenges(user_id,purpose,token_hash,destination,created_at,expires_at)
        SELECT $1,'email_change',$2,$3,t,t+interval '24 hours' FROM (SELECT clock_timestamp() AS t) stamp
        RETURNING id,destination AS email,expires_at AS "expiresAt",created_at+interval '60 seconds' AS "resendAt"`,
        [actor.id, hash(secret), email],
      );
      await this.audit.record(
        sql,
        actor.id,
        'auth.email_change.requested',
        'user',
        actor.id,
      );
      return row!;
    });
    try {
      await this.delivery.send({
        purpose: 'email_change',
        destination: pending.email,
        token: secret,
      });
    } catch {
      await this.db.rows(
        'UPDATE auth_challenges SET used_at=clock_timestamp() WHERE id=$1 AND used_at IS NULL',
        [pending.id],
      );
      throw new ServiceUnavailableException(
        'Verification delivery unavailable',
      );
    }
    return pending;
  }
  resend(actor: Actor, body: unknown) {
    const { expectedUserId, id } = parse(pendingEmailActionSchema, body);
    checkEmailActor(actor, expectedUserId);
    return this.send(actor, { id });
  }
  async cancel(actor: Actor, body: unknown) {
    const { expectedUserId, id } = parse(pendingEmailActionSchema, body);
    checkEmailActor(actor, expectedUserId);
    return this.db.transaction(async (sql) => {
      await this.lockActor(sql, actor);
      const updated = await sql.query(
        `UPDATE auth_challenges SET used_at=clock_timestamp() WHERE id=$1 AND user_id=$2 AND ${live}`,
        [id, actor.id],
      );
      if (!updated.rowCount)
        throw new ConflictException('Confirmation request changed');
      await this.audit.record(
        sql,
        actor.id,
        'auth.email_change.cancelled',
        'user',
        actor.id,
      );
      return { ok: true };
    });
  }
  async needsOwner(value: string) {
    const [row] = await this.db.rows(
      `SELECT 1 FROM auth_challenges WHERE token_hash=$1 AND ${live}`,
      [hash(value)],
    );
    return Boolean(row);
  }
  async confirm(actor: Actor, body: unknown) {
    const input = parse(emailChangeConfirmSchema, body);
    try {
      return await this.db.transaction(async (sql) => {
        await this.lockActor(sql, actor);
        const {
          rows: [pending],
        } = await sql.query<{ id: string; destination: string }>(
          `SELECT id,destination FROM auth_challenges WHERE user_id=$1 AND token_hash=$2 AND ${live} FOR UPDATE`,
          [actor.id, hash(input.token)],
        );
        if (!pending)
          throw new BadRequestException('Invalid or expired verification');
        const consumed = await sql.query(
          `UPDATE auth_challenges SET used_at=clock_timestamp() WHERE id=$1 AND ${live}`,
          [pending.id],
        );
        if (!consumed.rowCount)
          throw new BadRequestException('Invalid or expired verification');
        await sql.query(
          'UPDATE users SET email=$2,email_verified_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1',
          [actor.id, pending.destination],
        );
        if (loadConfig().REGISTRATION_AUTO_APPROVE_EMAIL === 'true')
          await sql.query('SELECT approve_registration_by_email($1)', [
            actor.id,
          ]);
        await sql.query(
          'UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL',
          [actor.id, actor.session_id],
        );
        await this.audit.record(
          sql,
          actor.id,
          'auth.email_change.confirmed',
          'user',
          actor.id,
        );
        return { ok: true };
      });
    } catch (error) {
      if (
        (error as { code?: string; constraint?: string }).code === '23505' &&
        (error as { constraint?: string }).constraint === 'users_email_key'
      )
        throw new ConflictException('Email unavailable');
      throw error;
    }
  }
}
