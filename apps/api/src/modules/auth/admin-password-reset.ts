import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  type Actor,
  AdminOnly,
  CurrentActor,
  hash,
  parse,
  requireStaffSession,
  token,
  uuid,
} from '../../common/security';
import { Audit } from '../audit/audit';
import { Database, type Sql } from '../database/database';
import { VerificationDelivery } from './delivery';
import { lockPhoneOtpActor } from './phone-otp';
import { storeVerificationChallenge } from './verification-challenge';

export const adminPasswordResetInput = z.strictObject({
  expectedActorId: uuid,
  expectedEmail: z.email().max(254),
});

// The recipient's row lock serializes concurrent sends, even across admins.
// Count all link requests, including used links and failed delivery attempts.
async function retryDelay(sql: Sql, userId: string) {
  const { rows } = await sql.query<{ seconds: number }>(
    `WITH moment AS MATERIALIZED (SELECT clock_timestamp() AS t), recent AS (
       SELECT created_at FROM auth_challenges, moment
       WHERE user_id=$1 AND purpose='reset' AND created_at>t-interval '1 hour'
       ORDER BY created_at DESC LIMIT 5
     )
     SELECT ceil(extract(epoch FROM greatest(t, latest+interval '60 seconds',
         CASE WHEN total=5 THEN oldest+interval '1 hour' END)-t))::int AS seconds
     FROM moment, (SELECT count(*) AS total, max(created_at) AS latest, min(created_at) AS oldest FROM recent) counts`,
    [userId],
  );
  return rows[0]!.seconds;
}

@Injectable()
export class AdminPasswordResetService {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly delivery: VerificationDelivery,
  ) {}

  async request(actor: Actor, id: string, body: unknown) {
    const userId = parse(uuid, id).toLowerCase();
    const input = parse(adminPasswordResetInput, body);
    if (actor.id !== input.expectedActorId)
      throw new ConflictException('Account changed');
    const secret = token();
    const destination = await this.db.transaction(async (sql) => {
      // The selected account can itself be an administrator. Lock in UUID order.
      const users = await this.db.rows<{
        id: string;
        email: string;
        admin: boolean;
        eligible: boolean;
      }>(
        `SELECT id,email,
           (role='admin' AND active AND registration_approval_state='approved'
            AND email_verified_at IS NOT NULL AND phone_verified_at IS NOT NULL) AS admin,
           (active AND email_verified_at IS NOT NULL) AS eligible
         FROM users WHERE id IN ($1,$2) ORDER BY id FOR NO KEY UPDATE`,
        [actor.id, userId],
        sql,
      );
      if (!users.find((user) => user.id === actor.id)?.admin)
        throw new ForbiddenException();
      await lockPhoneOtpActor(sql, actor);
      await requireStaffSession(this.db, actor, sql);
      const target = users.find((user) => user.id === userId);
      if (!target) throw new NotFoundException();
      if (!target.eligible || target.email !== input.expectedEmail)
        throw new ConflictException('Account details changed');
      const seconds = await retryDelay(sql, target.id);
      if (seconds > 0) {
        throw new HttpException(
          {
            code: 'admin_password_reset_rate_limited',
            retryAfterSeconds: seconds,
          },
          429,
        );
      }
      await storeVerificationChallenge(
        sql,
        target.id,
        'reset',
        target.email,
        secret,
      );
      await this.audit.record(
        sql,
        actor.id,
        'admin.password_reset.requested',
        'user',
        target.id,
      );
      return target.email;
    });

    try {
      await this.delivery.send({
        purpose: 'reset',
        destination,
        token: secret,
      });
    } catch {
      // Never retain provider errors or revoke a later replacement link.
      await this.db.transaction(async (sql) => {
        await sql.query(
          `UPDATE auth_challenges SET used_at=clock_timestamp()
           WHERE user_id=$1 AND purpose='reset' AND token_hash=$2 AND used_at IS NULL`,
          [userId, hash(secret)],
        );
        await this.audit.record(
          sql,
          actor.id,
          'admin.password_reset.delivery_failed',
          'user',
          userId,
        );
      });
      throw new ServiceUnavailableException(
        'Verification delivery unavailable',
      );
    }
    return { accepted: true };
  }
}

@AdminOnly()
@Controller('v1/admin/users')
export class AdminPasswordResetController {
  constructor(private readonly service: AdminPasswordResetService) {}

  @Post(':id/password-reset')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  request(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.request(actor, id, body);
  }
}
