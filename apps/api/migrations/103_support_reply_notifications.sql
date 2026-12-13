ALTER TABLE support_tickets ADD COLUMN reply_read_at timestamptz;

-- Existing answers remain in history without appearing as newly arrived.
UPDATE support_tickets SET reply_read_at=replied_at
  WHERE author_user_id IS NOT NULL AND replied_at IS NOT NULL;

ALTER TABLE support_tickets ADD CONSTRAINT support_ticket_reply_read_check
  CHECK (reply_read_at IS NULL OR replied_at IS NOT NULL);

ALTER TABLE notifications DROP CONSTRAINT notifications_shape_check;

ALTER TABLE notifications ADD CONSTRAINT notifications_shape_check CHECK (
  (kind IN ('support.ticket', 'support.reply') AND ticket_id IS NOT NULL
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

CREATE UNIQUE INDEX notifications_support_reply_ticket
  ON notifications(ticket_id) WHERE kind = 'support.reply';

CREATE INDEX support_tickets_author_history
  ON support_tickets(author_user_id, created_at DESC, id DESC)
  WHERE author_user_id IS NOT NULL;

CREATE INDEX support_tickets_author_unread
  ON support_tickets(author_user_id)
  WHERE reply IS NOT NULL AND reply_read_at IS NULL;
