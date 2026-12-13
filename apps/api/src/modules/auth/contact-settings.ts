import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpException,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  parse,
  listingContactManager,
  seller,
  trustedRequestIp,
  uuid,
} from '../../common/security';
import { loadConfig, phoneOtpCapability } from '../../config';
import { requireLivePhone } from './contact-guards';
import { Audit } from '../audit/audit';
import { Database, Sql } from '../database/database';
import {
  lockPhoneOtpActor,
  phoneOtpDigest,
  phoneOtpResendAfter,
  phoneOtpResendMinutes,
  phoneOtpValidityMinutes,
  reservePhoneOtpSend,
} from './phone-otp';
import { PhoneOtpDelivery, PhoneOtpDispatch } from './phone-otp-delivery';
import {
  enqueueNotificoreSms,
  readSmsDelivery,
  smsChallengeCode,
} from './notificore-outbox';

export const contactModeSchema = z.enum(['messages', 'calls', 'both']);
export const contactSettingsPatchSchema = z
  .object({ mode: contactModeSchema })
  .strict();
const contactPhoneInput = z.string().min(8).max(64);
const canonicalPhone = z
  .string()
  .regex(/^\+[1-9][0-9]{7,14}$/, 'Введите номер в международном формате.');
export const contactPhoneRequestSchema = z
  .object({ phone: contactPhoneInput })
  .strict();
export const contactPhoneVerifySchema = z
  .object({ phone: contactPhoneInput, code: z.string().regex(/^[0-9]{6}$/) })
  .strict();
export const contactSettingsSchema = z.object({
  mode: contactModeSchema,
  phones: z.array(
    z.object({
      id: uuid,
      phone: canonicalPhone,
      primary: z.boolean(),
      verified: z.boolean(),
    }),
  ),
});
export const contactPhoneRequestResultSchema = z.object({
  expiresAt: z.iso.datetime(),
  resendAfter: z.iso.datetime(),
  delivery: z.enum(['accepted', 'unknown']),
});
type Settings = z.infer<typeof contactSettingsSchema>;
type RequestResult = z.infer<typeof contactPhoneRequestResultSchema>;
type Challenge = {
  id: string;
  created_at: Date;
  expires_at: Date;
  delivery: PhoneOtpDispatch;
};

function normalizePhone(input: string) {
  const compact = input.replace(/[\s()-]/g, '');
  return parse(
    canonicalPhone,
    /^8\d{10}$/.test(compact) ? '+7' + compact.slice(1) : compact,
  );
}
function unavailable(): never {
  throw new ServiceUnavailableException({
    code: 'phone_otp_unavailable',
    message: 'Подтверждение номера по СМС временно недоступно.',
  });
}
function otpPepper() {
  const config = loadConfig();
  if (!phoneOtpCapability(config).available) unavailable();
  return Buffer.from(config.PHONE_OTP_PEPPER!, 'base64url');
}
function phoneLimit(): never {
  throw new ConflictException({
    code: 'contact_phone_limit',
    message: 'Уже добавлены два дополнительных номера.',
  });
}
function result(row: Challenge): RequestResult {
  if (row.delivery === 'unavailable') unavailable();
  return {
    expiresAt: row.expires_at.toISOString(),
    resendAfter: phoneOtpResendAfter(row.created_at),
    delivery: row.delivery,
  };
}

@Injectable()
export class ContactSettingsService {
  constructor(
    private readonly db: Database,
    private readonly gateway: PhoneOtpDelivery,
    private readonly audit: Audit,
  ) {}

  private async lockSeller(sql: Sql, actor: Actor, requireIdentity = false) {
    await lockPhoneOtpActor(sql, actor);
    const {
      rows: [user],
    } = await sql.query<Actor>(
      'SELECT role,email_verified_at,phone_verified_at,registration_approval_state FROM users WHERE id=$1',
      [actor.id],
    );
    if (!user || user.registration_approval_state !== 'approved')
      throw new ForbiddenException();
    if (requireIdentity) seller(user);
    else listingContactManager(user);
  }
  private async settings(sql: Sql, userId: string): Promise<Settings> {
    const {
      rows: [settings],
    } = await sql.query<Settings>(
      `SELECT u.contact_mode AS mode, COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id',p.id,'phone',p.phone,'primary',p.slot=0,'verified',p.verified_at IS NOT NULL) ORDER BY p.slot)
        FROM seller_contact_phones p WHERE p.user_id=u.id),'[]'::jsonb) AS phones
       FROM users u WHERE u.id=$1`,
      [userId],
    );
    if (!settings) throw new NotFoundException();
    return settings;
  }
  get(actor: Actor) {
    listingContactManager(actor);
    return this.settings(this.db.pool, actor.id);
  }
  change(actor: Actor, body: unknown) {
    const { mode } = parse(contactSettingsPatchSchema, body);
    return this.db.transaction(async (sql) => {
      await this.lockSeller(sql, actor);
      if (mode !== 'messages')
        await requireLivePhone(sql, actor.id, null, mode);
      const changed = await sql.query(
        'UPDATE users SET contact_mode=$2 WHERE id=$1 AND contact_mode<>$2',
        [actor.id, mode],
      );
      if (changed.rowCount)
        await this.audit.record(
          sql,
          actor.id,
          'account.contact_mode.changed',
          'user',
          actor.id,
          { mode },
        );
      return this.settings(sql, actor.id);
    });
  }
  private async freeSlot(sql: Sql, userId: string, phone: string) {
    const { rows } = await sql.query<{ slot: number; phone: string }>(
      'SELECT slot,phone FROM seller_contact_phones WHERE user_id=$1',
      [userId],
    );
    if (rows.some((row) => row.phone === phone))
      throw new ConflictException({
        code: 'contact_phone_exists',
        message: 'Этот номер уже сохранён в вашем профиле.',
      });
    const slot = [1, 2].find((slot) => !rows.some((row) => row.slot === slot));
    if (!slot) phoneLimit();
    return slot;
  }
  save(actor: Actor, body: unknown) {
    listingContactManager(actor);
    const phone = normalizePhone(parse(contactPhoneRequestSchema, body).phone);
    return this.db.transaction(async (sql) => {
      await this.lockSeller(sql, actor);
      const current = await this.settings(sql, actor.id);
      if (
        current.phones.some((entry) => entry.phone === phone && !entry.primary)
      )
        return current;
      const slot = await this.freeSlot(sql, actor.id, phone);
      const {
        rows: [added],
      } = await sql.query<{ id: string }>(
        'INSERT INTO seller_contact_phones(user_id,phone,slot,verified_at) VALUES($1,$2,$3,NULL) RETURNING id',
        [actor.id, phone, slot],
      );
      await this.audit.record(
        sql,
        actor.id,
        'account.contact_phone.added',
        'seller_contact_phone',
        added!.id,
      );
      return this.settings(sql, actor.id);
    });
  }
  async request(
    actor: Actor,
    body: unknown,
    trustedIp: string,
  ): Promise<RequestResult> {
    seller(actor);
    const phone = normalizePhone(parse(contactPhoneRequestSchema, body).phone);
    const pepper = otpPepper();
    const allocation = await this.db.transaction(async (sql) => {
      await this.lockSeller(sql, actor, true);
      await this.freeSlot(sql, actor.id, phone);
      await sql.query(
        'DELETE FROM seller_contact_phone_challenges WHERE user_id=$1 AND expires_at<=clock_timestamp()',
        [actor.id],
      );
      const {
        rows: [recent],
      } = await sql.query<Challenge>(
        `SELECT id,created_at,expires_at,delivery FROM seller_contact_phone_challenges
         WHERE user_id=$1 AND phone=$2 AND attempts<5 AND expires_at>clock_timestamp()
           AND created_at+interval '${phoneOtpResendMinutes} minutes'>clock_timestamp()`,
        [actor.id, phone],
      );
      if (recent) {
        const delivery = await readSmsDelivery(sql, recent.id);
        return {
          row: { ...recent, delivery: delivery?.delivery ?? recent.delivery },
        };
      }
      await reservePhoneOtpSend(sql, actor.id, phone, trustedIp);
      const id = randomUUID();
      const code = smsChallengeCode(id);
      const digest = phoneOtpDigest(
        pepper,
        id,
        'seller-contact:' + actor.id,
        phone,
        code,
      );
      const {
        rows: [row],
      } = await sql.query<Challenge>(
        `INSERT INTO seller_contact_phone_challenges(id,user_id,phone,code_digest,created_at,expires_at)
         SELECT $1,$2,$3,$4,t,t+interval '${phoneOtpValidityMinutes} minutes' FROM (SELECT clock_timestamp() t) stamp
         ON CONFLICT(user_id,phone) DO UPDATE SET id=excluded.id,code_digest=excluded.code_digest,
          attempts=0,created_at=excluded.created_at,expires_at=excluded.expires_at,delivery='unknown'
         RETURNING id,created_at,expires_at,delivery`,
        [id, actor.id, phone, digest],
      );
      await this.audit.record(
        sql,
        actor.id,
        'account.contact_phone.requested',
        'contact_phone_challenge',
        id,
      );
      const queued = await enqueueNotificoreSms(sql, {
        version: 1,
        challengeId: id,
        destination: phone,
        expiresAt: row!.expires_at.toISOString(),
      });
      return { row: row!, code: queued ? undefined : code };
    });
    if (!allocation.code) return result(allocation.row);
    const { row, code } = allocation;
    let delivery: PhoneOtpDispatch = 'unknown';
    try {
      delivery = await this.gateway.send({
        version: 1,
        challengeId: row.id,
        destination: phone,
        code,
        expiresAt: row.expires_at.toISOString(),
      });
    } catch {
      // A lost acknowledgement is ambiguous. Retrying immediately could duplicate the SMS.
    }
    await this.db.pool.query(
      'UPDATE seller_contact_phone_challenges SET delivery=$2 WHERE id=$1',
      [row.id, delivery],
    );
    return result({ ...row, delivery });
  }
  async verify(actor: Actor, body: unknown) {
    seller(actor);
    const input = parse(contactPhoneVerifySchema, body);
    const phone = normalizePhone(input.phone);
    const pepper = otpPepper();
    const settings = await this.db.transaction(async (sql) => {
      await this.lockSeller(sql, actor, true);
      const {
        rows: [row],
      } = await sql.query<{ id: string; code_digest: string }>(
        `SELECT id,code_digest FROM seller_contact_phone_challenges WHERE user_id=$1 AND phone=$2
         AND attempts<5 AND expires_at>clock_timestamp() AND delivery<>'unavailable' FOR UPDATE`,
        [actor.id, phone],
      );
      if (!row) return;
      const expected = Buffer.from(
        phoneOtpDigest(
          pepper,
          row.id,
          'seller-contact:' + actor.id,
          phone,
          input.code,
        ),
        'hex',
      );
      if (!timingSafeEqual(expected, Buffer.from(row.code_digest, 'hex'))) {
        await sql.query(
          'UPDATE seller_contact_phone_challenges SET attempts=attempts+1 WHERE id=$1',
          [row.id],
        );
        return;
      }
      const slot = await this.freeSlot(sql, actor.id, phone);
      const {
        rows: [added],
      } = await sql.query<{ id: string }>(
        'INSERT INTO seller_contact_phones(user_id,phone,slot) VALUES ($1,$2,$3) RETURNING id',
        [actor.id, phone, slot],
      );
      await sql.query(
        'DELETE FROM seller_contact_phone_challenges WHERE id=$1',
        [row.id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'account.contact_phone.confirmed',
        'seller_contact_phone',
        added!.id,
      );
      return this.settings(sql, actor.id);
    });
    if (!settings)
      throw new BadRequestException({
        code: 'contact_phone_invalid_code',
        message: 'Код неверен или срок его действия истёк.',
      });
    return settings;
  }
  remove(actor: Actor, id: string) {
    return this.db.transaction(async (sql) => {
      await this.lockSeller(sql, actor);
      const current = await this.settings(sql, actor.id);
      const phone = current.phones.find((phone) => phone.id === id);
      if (!phone) throw new NotFoundException();
      if (phone.primary)
        throw new ConflictException({
          code: 'contact_phone_primary',
          message: 'Основной номер меняется в настройках входа.',
        });
      if (current.mode !== 'messages')
        await requireLivePhone(sql, actor.id, id, current.mode);
      await sql.query(
        'DELETE FROM seller_contact_phones WHERE user_id=$1 AND id=$2',
        [actor.id, id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'account.contact_phone.removed',
        'seller_contact_phone',
        id,
      );
      return this.settings(sql, actor.id);
    });
  }
}

@Controller('v1/account')
export class ContactSettingsController {
  constructor(private readonly service: ContactSettingsService) {}
  @Get('contact-settings')
  @Header('Cache-Control', 'private, no-store')
  get(@CurrentActor() actor: Actor) {
    return this.service.get(actor);
  }
  @Patch('contact-settings')
  @Header('Cache-Control', 'private, no-store')
  change(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.change(actor, body);
  }
  @Post('contact-phones')
  @Header('Cache-Control', 'private, no-store')
  save(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.save(actor, body);
  }
  @Post('contact-phones/request')
  @Header('Cache-Control', 'private, no-store')
  async request(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.service.request(actor, body, trustedRequestIp(req));
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const details = error.getResponse();
        if (
          typeof details === 'object' &&
          'retryAfterSeconds' in details &&
          typeof details.retryAfterSeconds === 'number'
        )
          res.setHeader('Retry-After', details.retryAfterSeconds);
      }
      throw error;
    }
  }
  @Post('contact-phones/verify')
  @Header('Cache-Control', 'private, no-store')
  verify(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.verify(actor, body);
  }
  @Delete('contact-phones/:id')
  @Header('Cache-Control', 'private, no-store')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.remove(actor, parse(uuid, id).toLowerCase());
  }
}
