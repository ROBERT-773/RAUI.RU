CREATE INDEX notification_unread_page
  ON notifications(user_id, id DESC) WHERE read_at IS NULL;
