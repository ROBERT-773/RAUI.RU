import { ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { uuid } from '../../common/security';
import type { Database, Sql } from '../database/database';
import { SMTP_DEADLINE_MS } from './reset-smtp';

export const emailOtpReceiptSchema = z.strictObject({
  challengeId: uuid,
  expiresAt: z.iso.datetime(),
  resendAfter: z.iso.datetime(),
});
type RequestResult = z.infer<typeof emailOtpReceiptSchema>;
export interface Challenge {
  dispatch_state: 'sending' | 'receipt' | 'unavailable';
  id: string;
  destination_digest: string;
  created_at: Date;
  expires_at: Date;
}
export function receipt(row: Challenge): RequestResult {
  return {
    challengeId: row.id,
    expiresAt: row.expires_at.toISOString(),
    resendAfter: new Date(row.created_at.getTime() + 60000).toISOString(),
  };
}

// Keep the existing domain and address lock so the two purposes share one
// address budget. The browser and proof inputs are purpose-specific.
export function digest(secret: Buffer, ...parts: string[]) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['raui.email-sign-in.v1', ...parts]))
    .digest('hex');
}
// All budget checks and allocations for an address serialize across browsers.
export async function lockDestination(sql: Sql, dest: string) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'email-sign-in:' + dest,
  ]);
}

export async function retryDelay(sql: Sql, dest: string) {
  const {
    rows: [row],
  } = await sql.query<{ delay: number }>(
    `WITH clock AS MATERIALIZED (SELECT clock_timestamp() AS t),
    sends AS (SELECT count(*) AS n,max(created_at) AS last,min(created_at) AS first FROM email_sign_in_challenges,clock
              WHERE destination_digest=$1 AND created_at>clock.t-interval '1 hour'),
    guesses AS (SELECT count(*) AS n,min(occurred_at) AS first FROM email_sign_in_failures,clock
              WHERE destination_digest=$1 AND occurred_at>clock.t-interval '1 hour')
    SELECT ceil(extract(epoch FROM greatest(clock.t,sends.last+interval '60 seconds',
      CASE WHEN sends.n>=5 THEN sends.first+interval '1 hour' END, CASE WHEN guesses.n>=5 THEN guesses.first+interval '1 hour' END)-clock.t))::int AS delay
    FROM clock,sends,guesses`,
    [dest],
  );
  return row!.delay;
}

export async function replay(db: Database, row: Challenge) {
  // The allocating request commits before SMTP, so a replay can arrive while
  // mail is in flight. Hold no database connection during the bounded wait.
  const maxWait = SMTP_DEADLINE_MS + 1000;
  const age = Math.max(0, Date.now() - row.created_at.getTime());
  const until = performance.now() + Math.max(0, maxWait - age);
  let state = row.dispatch_state;
  for (let wait = 100; state === 'sending' && performance.now() < until;) {
    await delay(Math.min(wait, until - performance.now()));
    const [latest] = await db.rows<Pick<Challenge, 'dispatch_state'>>(
      'SELECT dispatch_state FROM email_sign_in_challenges WHERE id=$1',
      [row.id],
    );
    state = latest?.dispatch_state ?? 'receipt';
    wait = Math.min(wait * 2, 800);
  }
  if (state === 'unavailable')
    throw new ServiceUnavailableException('Email code unavailable');
  // If the sender stopped before recording an outcome, SMTP might already
  // have accepted the message. The old receipt is safe to return and reuse.
  return receipt(row);
}

// Caller holds the destination and user locks. A bad guess must commit the
// attempt counters, so report failure without throwing in the transaction.
export async function consumeEmailCode(
  db: Database,
  sql: Sql,
  challengeId: string,
  browser: string,
  dest: string,
  proof: string,
) {
  const [challenge] = await db.rows<{
    code_digest: string;
    user_id: string | null;
    eligible_at_request: boolean;
  }>(
    `SELECT user_id,code_digest,eligible_at_request FROM email_sign_in_challenges
    WHERE id=$1 AND browser_digest=$2 AND destination_digest=$3 AND used_at IS NULL AND attempts<5 AND expires_at>clock_timestamp() FOR UPDATE`,
    [challengeId, browser, dest],
    sql,
  );
  if (!challenge) return null;
  const [budget] = await db.rows<{ ok: boolean }>(
    "SELECT count(*)<5 AS ok FROM email_sign_in_failures WHERE destination_digest=$1 AND occurred_at>clock_timestamp()-interval '1 hour'",
    [dest],
    sql,
  );
  if (!budget?.ok) return null;
  if (
    !timingSafeEqual(
      Buffer.from(challenge.code_digest, 'hex'),
      Buffer.from(proof, 'hex'),
    )
  ) {
    await sql.query(
      'UPDATE email_sign_in_challenges SET attempts=attempts+1 WHERE id=$1',
      [challengeId],
    );
    await sql.query(
      'INSERT INTO email_sign_in_failures(destination_digest) VALUES($1)',
      [dest],
    );
    return null;
  }
  const consumed = await sql.query(
    'UPDATE email_sign_in_challenges SET used_at=clock_timestamp() WHERE id=$1 AND expires_at>clock_timestamp() AND used_at IS NULL',
    [challengeId],
  );
  return consumed.rowCount ? challenge : null;
}
