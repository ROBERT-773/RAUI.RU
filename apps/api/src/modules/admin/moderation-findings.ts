import { z } from 'zod';

// Project a closed vocabulary only. Raw reports can include private details of
// the other review scope, contacts or identifiers of duplicate candidates.
const channels = {
  person: 'photo',
  person_detected: 'photo',
  person_in_photo: 'photo',
  face_detected: 'photo',
  vehicle: 'photo',
  contacts_in_description: 'text',
  contact_details: 'text',
  invalid_listing_text: 'text',
  prohibited_content: 'text',
  missing_title: 'text',
  advance_payment_before_viewing: 'text',
  external_identity_collection: 'text',
  invalid_price: 'both',
  duplicate_candidate: 'both',
} as const;
export const moderationFinding = z.object({
  code: z.enum(Object.keys(channels) as (keyof typeof channels)[]),
  severity: z.enum(['review', 'block']),
  confidence: z.number().min(0).max(1),
});
export function visibleFindings(
  input: unknown,
  scope: 'photo' | 'text' | 'both',
) {
  if (!Array.isArray(input)) return [];
  return input.flatMap((item) => {
    const result = moderationFinding.safeParse(item);
    if (!result.success) return [];
    return scope === 'both' || channels[result.data.code] === scope
      ? [result.data]
      : [];
  });
}
