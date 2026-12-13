import versions from '@raui/config/registration-documents.json';
import listingRules from '@raui/config/registration-listing-rules.json';
import processingConsent from '@raui/config/registration-processing-consent.json';
import { z } from 'zod';
import type { Sql } from '../database/database';
import {
  newsletterConsentVersionSchema,
  writeNewsletterConsent,
} from './newsletter-consent';

export const registrationAcceptanceSchema = z.strictObject({
  termsAccepted: z.literal(true),
  privacyAcknowledged: z.literal(true),
  termsVersion: z.literal(versions.termsVersion),
  privacyVersion: z.literal(versions.privacyVersion),
});

export const signupAcceptanceSchema = registrationAcceptanceSchema.extend({
  listingRulesAccepted: z.literal(true),
  listingRulesVersion: z.literal(listingRules.version),
  newsletterConsentVersion: newsletterConsentVersionSchema.optional(),
  processingConsentVersion: z.literal(processingConsent.version).optional(),
});
export const registrationProcessingConsentResponse = z.strictObject({
  active: z.boolean(),
});

export { versions as registrationDocumentVersions };
export const sessionAcceptanceSchema = registrationAcceptanceSchema.extend({
  expectedUserId: z.uuid(),
});
// Both callers bind the session token or user ID at $1 and the current revisions at $2/$3.
export const documentsAcceptedSql = `EXISTS (SELECT 1 FROM registration_document_acceptances a WHERE a.user_id=u.id AND a.terms_accepted_version=$2 AND a.privacy_acknowledged_version=$3)`;

export function recordRegistrationAcceptance(
  sql: Sql,
  userId: string,
  acceptance: z.infer<typeof registrationAcceptanceSchema>,
) {
  return sql.query(
    'INSERT INTO registration_document_acceptances(user_id,terms_accepted_version,privacy_acknowledged_version) VALUES ($1,$2,$3) ON CONFLICT (user_id,terms_accepted_version,privacy_acknowledged_version) DO NOTHING',
    [userId, acceptance.termsVersion, acceptance.privacyVersion],
  );
}

export async function recordSignupAcceptance(
  sql: Sql,
  userId: string,
  acceptance: z.infer<typeof signupAcceptanceSchema>,
) {
  await recordRegistrationAcceptance(sql, userId, acceptance);
  await sql.query(
    'INSERT INTO registration_listing_rule_acceptances(user_id,rules_version) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [userId, acceptance.listingRulesVersion],
  );
  if (acceptance.newsletterConsentVersion)
    await writeNewsletterConsent(sql, userId, true);
  if (acceptance.processingConsentVersion)
    await sql.query(
      'INSERT INTO registration_processing_consents(user_id,consent_version) VALUES ($1,$2)',
      [userId, acceptance.processingConsentVersion],
    );
}

export async function readRegistrationProcessingConsent(
  sql: Sql,
  userId: string,
) {
  const { rows } = await sql.query<{ active: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM registration_processing_consents
      WHERE user_id=$1 AND withdrawn_at IS NULL) AS active`,
    [userId],
  );
  return { active: rows[0]?.active === true };
}

export async function withdrawRegistrationProcessingConsent(
  sql: Sql,
  userId: string,
) {
  await sql.query(
    `UPDATE registration_processing_consents
      SET withdrawn_at=greatest(clock_timestamp(),collected_at)
      WHERE user_id=$1 AND withdrawn_at IS NULL`,
    [userId],
  );
  return { active: false };
}
