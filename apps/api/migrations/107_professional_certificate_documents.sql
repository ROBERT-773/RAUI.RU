ALTER TABLE professional_certificates
  ADD COLUMN published boolean NOT NULL DEFAULT true,
  ADD COLUMN media_type text NOT NULL DEFAULT 'image/webp',
  ADD COLUMN title text CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  ADD COLUMN object_key text UNIQUE,
  ALTER COLUMN image DROP NOT NULL,
  ADD CONSTRAINT professional_certificate_storage_check CHECK (
    (image IS NOT NULL AND object_key IS NULL AND media_type = 'image/webp')
    OR (image IS NULL AND object_key IS NOT NULL AND (
      (media_type = 'image/webp' AND object_key = 'profile-certificates/' || id::text || '.webp')
      OR (media_type = 'application/pdf' AND object_key = 'profile-certificates/' || id::text || '.pdf')
    ))
  );

-- Existing WebP certificates retain visibility. Each new upload starts private.
ALTER TABLE professional_certificates ALTER COLUMN published SET DEFAULT false;

CREATE FUNCTION queue_removed_professional_certificate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at)
  VALUES (OLD.id,ARRAY[OLD.object_key],clock_timestamp());
  RETURN NULL;
END;
$$;

CREATE TRIGGER removed_professional_certificate AFTER DELETE ON professional_certificates
FOR EACH ROW WHEN (OLD.object_key IS NOT NULL) EXECUTE FUNCTION queue_removed_professional_certificate();
