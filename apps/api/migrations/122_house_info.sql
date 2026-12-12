CREATE TABLE house_info (
  address text NOT NULL CHECK (char_length(btrim(address)) BETWEEN 3 AND 500),
  fias_guid uuid PRIMARY KEY,
  floors smallint CHECK (floors BETWEEN 1 AND 200),
  year smallint CHECK (year BETWEEN 1000 AND 2200),
  coordinates geography(Point,4326)
);

CREATE INDEX house_info_normalized_address_idx ON house_info (
  (regexp_replace(regexp_replace(
    replace(lower(translate(normalize(btrim(address), NFKC),
      'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеежзийклмнопрстуфхцчшщъыьэюя')), 'ё', 'е'),
    '[[:space:]]*,[[:space:]]*', ', ', 'g'), '[[:space:]]+', ' ', 'g'))
);

CREATE INDEX house_info_coordinates_idx ON house_info USING gist (coordinates);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'raui_app')
     AND current_user <> 'raui_app' THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON house_info FROM raui_app;
    GRANT SELECT ON house_info TO raui_app;
  END IF;
END;
$$;
