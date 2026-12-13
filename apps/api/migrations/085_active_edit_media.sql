ALTER TABLE media
  ALTER COLUMN listing_id DROP NOT NULL,
  ADD COLUMN active_edit_id uuid REFERENCES listing_active_edits(id),
  ADD COLUMN active_edit_discarded_at timestamptz,
  ADD CONSTRAINT media_one_parent
    CHECK ((listing_id IS NULL) <> (active_edit_id IS NULL)),
  ADD CONSTRAINT media_discarded_is_private
    CHECK (active_edit_discarded_at IS NULL OR active_edit_id IS NOT NULL);

CREATE INDEX media_active_edit ON media(active_edit_id, created_at, id)
  WHERE active_edit_id IS NOT NULL;
