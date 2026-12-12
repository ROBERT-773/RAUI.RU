ALTER TABLE listings ADD COLUMN deleted_at timestamptz;
ALTER TABLE listings ADD CONSTRAINT removed_listing_is_archived CHECK (deleted_at IS NULL OR status='archived');
