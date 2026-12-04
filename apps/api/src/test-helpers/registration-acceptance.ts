import { recordRegistrationAcceptance } from '../modules/auth/registration-acceptance';
import type { Sql } from '../modules/database/database';
import versions from '@raui/config/registration-documents.json';
export const acceptance = {
  termsAccepted: true,
  privacyAcknowledged: true,
  ...versions,
} as const;

export function acceptFixtureDocuments(sql: Sql, userId: string) {
  return recordRegistrationAcceptance(sql, userId, acceptance);
}
