ALTER TABLE notifications
  ADD COLUMN ticket_id uuid REFERENCES support_tickets(id) ON DELETE CASCADE,
  DROP CONSTRAINT notifications_shape_check;

ALTER TABLE notifications ADD CONSTRAINT notifications_shape_check CHECK (
  (kind = 'support.ticket' AND ticket_id IS NOT NULL
    AND thread_id IS NULL AND listing_id IS NULL
    AND subscription_version IS NULL AND listing_version IS NULL
    AND dedupe_key IS NULL AND payload IS NULL
    AND captured_frequency IS NULL AND daily_run_id IS NULL)
  OR (ticket_id IS NULL AND (
    (kind = 'message' AND thread_id IS NOT NULL AND listing_id IS NULL
      AND subscription_version IS NULL AND listing_version IS NULL
      AND dedupe_key IS NULL AND payload IS NULL)
    OR (kind IN ('subscription.listing.price_drop','subscription.listing.availability')
      AND thread_id IS NULL AND listing_id IS NOT NULL
      AND subscription_version IS NOT NULL AND subscription_version > 0
      AND listing_version IS NOT NULL AND listing_version > 0
      AND dedupe_key IS NOT NULL AND length(dedupe_key) > 0
      AND payload IS NOT NULL AND jsonb_typeof(payload) = 'object')
  ))
);

CREATE UNIQUE INDEX notifications_support_ticket_recipient
  ON notifications(ticket_id,user_id) WHERE kind = 'support.ticket';
CREATE INDEX notifications_unread_support_by_user
  ON notifications(user_id) WHERE kind = 'support.ticket' AND read_at IS NULL;
