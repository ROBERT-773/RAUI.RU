import { hash, token } from '../common/security';
import { staffLoginEligible } from '../modules/auth/staff-sign-in';
import type { Sql } from '../modules/database/database';

/** Match the server-side marker used for a newly issued staff API session. */
export function staffBearerHash(secret: string) {
  const digest = hash(secret);
  return process.env.STAFF_TOTP_REQUIRED === 'true'
    ? digest
    : 'staff-api:v1:' + digest;
}

/** Granting a permission must never upgrade an existing user session. */
export async function freshStaffBearer(sql: Sql, userId: string) {
  const secret = token();
  const issued = await sql.query(
    `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
     SELECT u.id,$2,$3,now()+interval '1 day' FROM users u
     WHERE u.id=$1 AND ${staffLoginEligible}`,
    [userId, staffBearerHash(secret), hash(token())],
  );
  if (issued.rowCount !== 1) throw new Error('Ineligible staff fixture');
  return secret;
}
