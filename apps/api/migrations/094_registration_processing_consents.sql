CREATE TABLE registration_processing_consents (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_version text NOT NULL CHECK (consent_version <> ''),
  collected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  withdrawn_at timestamptz CHECK (withdrawn_at IS NULL OR withdrawn_at >= collected_at),
  PRIMARY KEY (user_id, consent_version)
);
