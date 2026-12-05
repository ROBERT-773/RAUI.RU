ALTER TABLE moderation_cases
  ADD COLUMN confirmed_violation boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT moderation_case_confirmed_violation_has_reviewer
    CHECK (NOT confirmed_violation OR (state = 'rejected' AND reviewer_id IS NOT NULL));

CREATE INDEX moderation_confirmed_decisions_by_listing
  ON moderation_cases(listing_id)
  WHERE state = 'rejected' AND reviewer_id IS NOT NULL;
