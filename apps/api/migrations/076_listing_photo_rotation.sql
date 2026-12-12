ALTER TABLE media ADD COLUMN rotation smallint NOT NULL DEFAULT 0
  CHECK (rotation IN (0, 90, 180, 270));
