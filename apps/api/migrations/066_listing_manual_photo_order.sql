ALTER TABLE media ADD COLUMN manual_photo_position smallint
  CHECK (manual_photo_position IS NULL OR
         (kind = 'photo' AND manual_photo_position BETWEEN 0 AND 20));
