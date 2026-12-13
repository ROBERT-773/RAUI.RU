ALTER TABLE moderation_cases ADD COLUMN auto_checked_at timestamptz;
CREATE INDEX moderation_auto_pending ON moderation_cases(created_at,id)
  WHERE state='pending' AND auto_checked_at IS NULL;
ALTER TABLE listing_history DROP CONSTRAINT listing_history_system_expiry;
ALTER TABLE listing_history ADD CONSTRAINT listing_history_system_events
  CHECK(actor_id IS NOT NULL OR event='listing.publication.expired' OR
    (event='moderation.decided' AND after_data @> '{"automatic":true}' AND before_data @> '{"status":"moderation"}'
      AND COALESCE(after_data->>'status','') IN ('published','rejected'))) NOT VALID;
ALTER TABLE listing_history VALIDATE CONSTRAINT listing_history_system_events;
