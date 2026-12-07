import versions from '@raui/config/registration-documents.json';
import { z } from 'zod';
import type { Sql } from '../database/database';
import { newsletterConsentVersionSchema } from './newsletter-consent';

export const registrationAcceptanceSchema = z.strictObject({
  termsAccepted: z.literal(true),
  privacyAcknowledged: z.literal(true),
  termsVersion: z.literal(versions.termsVersion),
  privacyVersion: z.literal(versions.privacyVersion),
});

export const signupAcceptanceSchema = registrationAcceptanceSchema.extend({
  newsletterConsentVersion: newsletterConsentVersionSchema.optional(),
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
