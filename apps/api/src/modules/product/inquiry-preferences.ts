import { Injectable, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { Actor, parse } from '../../common/security';
import { loadConfig } from '../../config';
import { Database, type Sql } from '../database/database';

export const inquiryPreferenceChanges = z
  .strictObject({
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    cities: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  })
  .refine((changes) => Object.keys(changes).length > 0);

const cityKey = (name: string) =>
  name.toLocaleLowerCase('ru').replaceAll('ё', 'е');

@Injectable()
export class InquiryPreferences {
  constructor(private readonly db: Database) {}

  async current(actor: Actor, sql?: Sql) {
    const [settings] = await this.db.rows<{
      email: boolean;
      sms: boolean;
      cities: string[];
      emailRecipient: string | null;
      smsRecipient: string | null;
    }>(
      `SELECT COALESCE(p.email,false) AS email,COALESCE(p.sms,false) AS sms,
        COALESCE(p.inquiry_cities,'{}'::text[]) AS cities,
        CASE WHEN u.email_verified_at IS NOT NULL THEN u.email END AS "emailRecipient",
        CASE WHEN u.phone_verified_at IS NOT NULL THEN u.phone END AS "smsRecipient"
       FROM users u LEFT JOIN notification_preferences p ON p.user_id=u.id
       WHERE u.id=$1 AND u.active`,
      [actor.id],
      sql,
    );
    if (!settings) throw new ForbiddenException();
    return {
      ...settings,
      externalAvailable: Boolean(loadConfig().NOTIFICATION_GATEWAY_URL),
    };
  }

  async save(actor: Actor, body: unknown) {
    const input = parse(inquiryPreferenceChanges, body);
    if (
      input.cities &&
      !['agent', 'agency', 'developer', 'owner'].includes(actor.role)
    )
      throw new ForbiddenException();
    const cities = input.cities && [
      ...new Map(input.cities.map((city) => [cityKey(city), city])).values(),
    ];
    return this.db.transaction(async (sql) => {
      await sql.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE', [
        actor.id,
      ]);
      const before = await this.current(actor, sql);
      if (
        input.email &&
        !before.email &&
        (!before.emailRecipient || !before.externalAvailable)
      )
        throw new ForbiddenException(
          'Для рассылки нужны подтверждённая почта и подключённый канал.',
        );
      if (
        input.sms &&
        !before.sms &&
        (!before.smsRecipient || !before.externalAvailable)
      )
        throw new ForbiddenException(
          'Для СМС нужны подтверждённый основной телефон и подключённый канал.',
        );
      await sql.query(
        `INSERT INTO notification_preferences(user_id,email,sms,inquiry_cities)
         VALUES($1,COALESCE($2,false),COALESCE($3,false),COALESCE($4::text[],'{}'))
         ON CONFLICT(user_id) DO UPDATE SET email=COALESCE($2,notification_preferences.email),
           sms=COALESCE($3,notification_preferences.sms),
           inquiry_cities=COALESCE($4::text[],notification_preferences.inquiry_cities),updated_at=now()`,
        [actor.id, input.email ?? null, input.sms ?? null, cities ?? null],
      );
      return this.current(actor, sql);
    });
  }
}
