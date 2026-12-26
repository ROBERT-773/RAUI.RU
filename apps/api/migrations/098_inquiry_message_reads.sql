ALTER TABLE inquiry_messages ADD COLUMN recipient_read_at timestamptz;

-- A legacy message and its optional notification shared the send transaction's
-- timestamp. Preserve known unread messages without reviving untracked history.
UPDATE inquiry_messages AS message
SET recipient_read_at = message.created_at
WHERE NOT EXISTS (
  SELECT 1
  FROM notifications AS notice
  WHERE notice.kind = 'message'
    AND notice.thread_id = message.thread_id
    AND notice.user_id <> message.sender_id
    AND notice.created_at = message.created_at
    AND notice.read_at IS NULL
);

CREATE INDEX inquiry_message_unread
  ON inquiry_messages(thread_id, id DESC) WHERE recipient_read_at IS NULL;
