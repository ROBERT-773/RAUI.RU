import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { z } from 'zod';
import { hash, parse, token } from '../../common/security';
import { loadConfig } from '../../config';
import type { Database, Sql } from '../database/database';
import { hasStaffAccess } from './email-change';
import {
  staffTotpAttempt,
  verifyStaffCode,
  type StaffFactor,
} from './staff-assurance';

export const staffLoginEligible = `u.active AND u.registration_approval_state='approved'
  AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL AND (${hasStaffAccess})`;
const credentialsDigest = `encode(sha256(convert_to(jsonb_build_array(
  u.password_hash,u.email,u.phone,extract(epoch from u.email_verified_at),
  extract(epoch from u.phone_verified_at))::text,'UTF8')),'hex')`;
export const staffLoginConfirmSchema = z.strictObject({
  ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().regex(/^\d{6}$/),
});

export function requireStaffSignInKey() {
  if (!loadConfig().STAFF_TOTP_ENCRYPTION_KEY)
    throw new ServiceUnavailableException('Staff verification unavailable');
}

export async function beginStaffSignIn<T>(
  sql: Sql,
  userId: string,
  issue: (sql: Sql, userId: string) => Promise<T>,
) {
  if (loadConfig().STAFF_TOTP_REQUIRED !== 'true') {
    // Both first-factor flows hold the account lock. A grant change locks the
    // same row, so eligibility and session issuance stay in one transaction.
    const eligible = await sql.query(
      `SELECT u.id FROM users u WHERE u.id=$1 AND ${staffLoginEligible} FOR UPDATE OF u`,
      [userId],
    );
    if (!eligible.rowCount)
      throw new UnauthorizedException('Invalid staff credentials');
    return issue(sql, userId);
  }
  requireStaffSignInKey();
  const ticket = token();
  const created = await sql.query(
    `UPDATE staff_totp_factors f SET login_ticket_digest=$2,
       login_credentials_digest=${credentialsDigest},login_expires_at=clock_timestamp()+interval '5 minutes'
     FROM users u WHERE u.id=$1 AND f.user_id=u.id AND f.activated_at IS NOT NULL AND ${staffLoginEligible}`,
    [userId, hash(ticket)],
  );
  if (!created.rowCount)
    throw new UnauthorizedException('Invalid staff credentials');
  return { ticket };
}

export async function finishStaffSignIn<T>(
  db: Database,
  body: unknown,
  issue: (sql: Sql, userId: string, factorId: string) => Promise<T>,
) {
  const { ticket, code } = parse(staffLoginConfirmSchema, body);
  const digest = hash(ticket);
  const [binding] = await db.rows<{ user_id: string }>(
    'SELECT user_id FROM staff_totp_factors WHERE login_ticket_digest=$1 AND login_expires_at>clock_timestamp()',
    [digest],
  );
  if (!binding) throw new UnauthorizedException('Invalid staff sign-in');
  // Charge the same account limit as authenticated challenges, outside the verification transaction.
  const key = await staffTotpAttempt(db, binding.user_id);
  try {
    return await db.transaction(async (sql) => {
      await sql.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [
        binding.user_id,
      ]);
      const [factor] = await db.rows<StaffFactor>(
        `SELECT f.id,f.encrypted_secret,f.last_verified_step,
           floor(extract(epoch from clock_timestamp()))::bigint AS unix_seconds
         FROM users u JOIN staff_totp_factors f ON f.user_id=u.id WHERE u.id=$1 AND ${staffLoginEligible}
           AND f.activated_at IS NOT NULL AND f.login_ticket_digest=$2
           AND f.login_expires_at>clock_timestamp() AND f.login_credentials_digest=${credentialsDigest}
         FOR UPDATE OF f`,
        [binding.user_id, digest],
        sql,
      );
      if (!factor) throw new UnauthorizedException('Invalid staff sign-in');
      const step = verifyStaffCode(binding.user_id, factor, code, key);
      const consumed = await sql.query(
        `UPDATE staff_totp_factors SET last_verified_step=$2,login_ticket_digest=NULL,
           login_credentials_digest=NULL,login_expires_at=NULL
         WHERE id=$1 AND login_expires_at>clock_timestamp()`,
        [factor.id, step],
      );
      if (!consumed.rowCount)
        throw new UnauthorizedException('Expired staff sign-in');
      return issue(sql, binding.user_id, factor.id);
    });
  } finally {
    key.fill(0);
  }
}
