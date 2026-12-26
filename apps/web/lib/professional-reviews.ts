export type PublicProfessionalReview = {
  id: string;
  rating: number;
  text: string;
  authorName: string;
  createdAt: string;
  ownerReply?: { text: string; createdAt: string } | null;
};

export type ProfessionalReviewAppeal = {
  state: 'pending' | 'dismissed' | 'removed';
  reason: string;
  explanation: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type OwnedProfessionalReview = PublicProfessionalReview & {
  ownerReply: { text: string; createdAt: string; version: number } | null;
  appeal: ProfessionalReviewAppeal | null;
};

export type ProfessionalReviewPage<T> = {
  items: T[];
  rating: number | null;
  reviewCount: number;
  writtenReviewCount?: number;
  page: number;
  hasMore: boolean;
};

export function publicWrittenReviewCount(
  summary: { reviewCount?: number; writtenReviewCount?: number },
  showRating = true,
) {
  return (
    summary.writtenReviewCount ?? (showRating ? summary.reviewCount : undefined)
  );
}
