import newsletterConsent from '@raui/config/newsletter-consent.json';
import { z } from 'zod';
import type { Sql } from '../database/database';

export const newsletterConsentVersion = newsletterConsent.version;
export const newsletterConsentVersionSchema = z.literal(
  newsletterConsentVersion,
);
export const newsletterConsentInput = z.discriminatedUnion('subscribed', [
  z.strictObject({
    subscribed: z.literal(true),
    consentVersion: newsletterConsentVersionSchema,
  }),
  z.strictObject({
    subscribed: z.literal(false),
    consentVersion: newsletterConsentVersionSchema.optional(),
  }),
]);
export const newsletterConsentResponse = z.strictObject({
  subscribed: z.boolean(),
  eligible: z.boolean(),
});

const latestChoice = `LEFT JOIN LATERAL (
    SELECT recipient_digest, consent_version, granted
    FROM newsletter_consent_events WHERE user_id=u.id ORDER BY id DESC LIMIT 1
  ) latest ON true`;

export async function readNewsletterConsent(sql: Sql, userId: string) {
  const { rows } = await sql.query<z.infer<typeof newsletterConsentResponse>>(
    `SELECT choice.subscribed,
       (choice.subscribed AND u.email_verified_at IS NOT NULL AND u.active
        AND u.registration_approval_state <> 'rejected') AS eligible
     FROM users u ${latestChoice}
     CROSS JOIN LATERAL (
       SELECT COALESCE(latest.granted AND latest.consent_version=$2
         AND latest.recipient_digest=digest(u.email,'sha256'),false) AS subscribed
     ) choice WHERE u.id=$1`,
    [userId, newsletterConsentVersion],
  );
  return rows[0] ?? { subscribed: false, eligible: false };
}

// Signup owns the newly inserted row. Existing users are locked before calling
// this function so updates serialize with address changes and other consent edits.
export function writeNewsletterConsent(
  sql: Sql,
  userId: string,
  granted: boolean,
) {
  return sql.query(
    `INSERT INTO newsletter_consent_events(user_id,recipient_digest,consent_version,granted)
     SELECT u.id, CASE WHEN $2 THEN digest(u.email,'sha256') ELSE latest.recipient_digest END,
       CASE WHEN $2 THEN $3 ELSE latest.consent_version END, $2
     FROM users u ${latestChoice}
     WHERE u.id=$1 AND CASE WHEN $2 THEN NOT COALESCE(latest.granted
       AND latest.consent_version=$3 AND latest.recipient_digest=digest(u.email,'sha256'),false)
       ELSE COALESCE(latest.granted,false) END`,
    [userId, granted, newsletterConsentVersion],
  );
}
