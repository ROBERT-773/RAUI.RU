import { recordRegistrationAcceptance } from '../modules/auth/registration-acceptance';
import type { Sql } from '../modules/database/database';
import versions from '@raui/config/registration-documents.json';
import listingRules from '@raui/config/registration-listing-rules.json';
export const documentAcceptance = {
  termsAccepted: true,
  privacyAcknowledged: true,
  ...versions,
} as const;
export const acceptance = {
  ...documentAcceptance,
  listingRulesAccepted: true,
  listingRulesVersion: listingRules.version,
} as const;

export function acceptFixtureDocuments(sql: Sql, userId: string) {
  return recordRegistrationAcceptance(sql, userId, documentAcceptance);
}
