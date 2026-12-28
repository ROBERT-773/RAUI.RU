ALTER TABLE media
  ADD COLUMN upload_batch_id uuid,
  ADD COLUMN upload_batch_at timestamptz,
  ADD COLUMN upload_batch_position smallint,
  ADD CONSTRAINT media_upload_batch_fields CHECK (
    num_nonnulls(upload_batch_id, upload_batch_at, upload_batch_position) = 0
    OR (
      num_nonnulls(upload_batch_id, upload_batch_at, upload_batch_position) = 3
      AND upload_batch_position BETWEEN 0 AND 20
    )
  );

CREATE UNIQUE INDEX media_upload_batch_slot
  ON media (listing_id, upload_batch_id, upload_batch_position)
  WHERE upload_batch_id IS NOT NULL;
