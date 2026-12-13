ALTER TABLE support_tickets
  ADD COLUMN author_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
