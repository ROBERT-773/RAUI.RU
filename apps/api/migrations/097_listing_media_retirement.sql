CREATE TABLE listing_media_retirements (
  listing_id uuid PRIMARY KEY REFERENCES listings(id)
);

-- A reclassified image can have both branded and unbranded variants in
-- normal and reclassified paths, plus its original.
ALTER TABLE professional_photo_cleanup
  DROP CONSTRAINT professional_photo_cleanup_object_keys_check,
  ADD CONSTRAINT professional_photo_cleanup_object_keys_check
    CHECK (cardinality(object_keys) BETWEEN 1 AND 32);
