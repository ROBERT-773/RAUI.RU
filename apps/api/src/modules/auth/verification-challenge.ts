import { hash } from '../../common/security';
import type { Sql } from '../database/database';
import type { VerificationMessage } from './delivery';

// The caller holds the user's row lock and owns the transaction and audit.
export async function storeVerificationChallenge(
  sql: Sql,
  userId: string,
  purpose: Exclude<VerificationMessage['purpose'], 'email_change'>,
  destination: string,
  secret: string,
) {
  await sql.query(
    'UPDATE auth_challenges SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',
    [userId, purpose],
  );
  await sql.query(
    `INSERT INTO auth_challenges(user_id,purpose,token_hash,destination,created_at,expires_at)
     SELECT $1,$2,$3,$4,t,t+$5::interval FROM (SELECT clock_timestamp() AS t) stamp`,
    [
      userId,
      purpose,
      hash(secret),
      destination,
      purpose === 'email' ? '24 hours' : '15 minutes',
    ],
  );
}
