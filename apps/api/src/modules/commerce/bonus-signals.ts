export const bonusShowcaseSlots = 3;

export function bonusHighlightUntil(
  listingId: 'candidate.listing_id' | '$1',
  publishedAt: 'visible.published_at' | '$2',
) {
  return `(SELECT max(bonus.ends_at) FROM bonus_promotion_activations bonus
    WHERE bonus.listing_id=${listingId} AND bonus.kind='highlight'
      AND bonus.started_at>=${publishedAt}
      AND bonus.started_at<=statement_timestamp() AND bonus.ends_at>statement_timestamp())`;
}
