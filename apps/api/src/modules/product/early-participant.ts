import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Injectable,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { Actor, CurrentActor, parse } from '../../common/security';
import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';

export const claimInput = z.strictObject({});
const keyVersion = 1;
export function participantSigner() {
  const value = process.env.EARLY_PARTICIPANT_HMAC_KEY_V1;
  if (!value || !/^[0-9a-f]{64}$/i.test(value))
    throw new Error('Ключ реестра ранних участников не настроен.');
  const key = Buffer.from(value, 'hex');
  const sign = (value: string) =>
    createHmac('sha256', key).update(value).digest('hex');
  return {
    version: keyVersion,
    verifier: sign('raui/early-participant/v1/key-check'),
    contacts: (email: string, phone: string) =>
      sign(
        JSON.stringify([
          'raui/early-participant/v1/contacts',
          email.toLowerCase().trim(),
          phone,
        ]),
      ),
  };
}

@Injectable()
export class EarlyParticipants {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
  ) {}

  status(actor: Actor, claim = false) {
    return claim
      ? this.db.transaction((sql) => this.lookup(sql, actor, true))
      : this.lookup(this.db.pool, actor, false);
  }

  private async lookup(sql: Sql, actor: Actor, claim: boolean) {
    const {
      rows: [user],
    } = await sql.query<{
      email: string;
      phone: string | null;
      verified: boolean;
      approved: boolean;
    }>(
      `SELECT u.email,u.phone,(u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL) AS verified,u.registration_approval_state='approved' AS approved
       FROM users u JOIN sessions s ON s.user_id=u.id WHERE u.id=$1 AND s.id=$2 AND s.revoked_at IS NULL
       AND s.expires_at>clock_timestamp() AND u.active
       ${claim ? 'FOR UPDATE OF u,s' : ''}`,
      [actor.id, actor.session_id],
    );
    if (!user) throw new UnauthorizedException();
    if (!user.approved) return { status: 'none' } as const;
    const assigned = await sql.query(
      'SELECT 1 FROM early_participants WHERE claimed_user_id=$1',
      [actor.id],
    );
    if (assigned.rowCount) return { status: 'confirmed' } as const;
    if (!user.verified || !user.phone) return { status: 'none' } as const;
    const {
      rows: [registry],
    } = await sql.query<{ verifier: string }>(
      'SELECT verifier FROM early_participant_keys WHERE version=$1',
      [keyVersion],
    );
    if (!registry) return { status: 'none' } as const;
    let signer: ReturnType<typeof participantSigner>;
    try {
      signer = participantSigner();
    } catch {
      throw new ServiceUnavailableException(
        'Проверка раннего участия временно недоступна.',
      );
    }
    if (registry.verifier !== signer.verifier)
      throw new ServiceUnavailableException(
        'Проверка раннего участия временно недоступна.',
      );
    const params = [signer.version, signer.contacts(user.email, user.phone)];
    const eligible =
      'key_version=$1 AND contact_digest=$2 AND claimed_at IS NULL';
    if (!claim) {
      const matched = await sql.query(
        `SELECT 1 FROM early_participants WHERE ${eligible}`,
        params,
      );
      return { status: matched.rowCount ? 'available' : 'none' };
    }
    const assignedNow = await sql.query(
      `UPDATE early_participants SET claimed_user_id=$3,claimed_at=clock_timestamp() WHERE ${eligible} RETURNING claimed_at`,
      [...params, actor.id],
    );
    if (!assignedNow.rowCount) return { status: 'none' } as const;
    await this.audit.record(
      sql,
      actor.id,
      'launch.benefits.claimed',
      'user',
      actor.id,
      { offerVersion: 'prelaunch-v1' },
    );
    return { status: 'confirmed' } as const;
  }
}

@Controller('v1/account/early-participant')
export class EarlyParticipantController {
  constructor(private readonly participants: EarlyParticipants) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@CurrentActor() actor: Actor) {
    return this.participants.status(actor);
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  claim(@CurrentActor() actor: Actor, @Body() body: unknown) {
    parse(claimInput, body ?? {});
    return this.participants.status(actor, true);
  }
}
