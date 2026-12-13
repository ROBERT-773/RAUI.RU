CREATE TABLE inquiry_message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id bigint NOT NULL UNIQUE REFERENCES inquiry_messages(id),
  reporter_id uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (reason IN ('spam', 'abuse', 'scam', 'other')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'dismissed', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  CHECK ((state = 'pending' AND decided_at IS NULL AND decided_by IS NULL) OR
         (state <> 'pending' AND decided_at IS NOT NULL AND decided_by IS NOT NULL))
);
CREATE INDEX inquiry_message_reports_queue
  ON inquiry_message_reports (created_at, id) WHERE state = 'pending';
