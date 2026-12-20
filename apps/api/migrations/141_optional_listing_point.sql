-- Unknown locations must not appear at the origin or a city centroid.
ALTER TABLE addresses ALTER COLUMN point DROP NOT NULL;
ALTER TABLE addresses ADD COLUMN coordinates_unconfirmed boolean
  GENERATED ALWAYS AS (point IS NULL) STORED;
