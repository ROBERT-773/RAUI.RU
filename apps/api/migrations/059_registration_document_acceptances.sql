CREATE TABLE registration_document_acceptances (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_accepted_version text NOT NULL CHECK (terms_accepted_version <> ''),
  privacy_acknowledged_version text NOT NULL CHECK (privacy_acknowledged_version <> ''),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, terms_accepted_version, privacy_acknowledged_version)
);
