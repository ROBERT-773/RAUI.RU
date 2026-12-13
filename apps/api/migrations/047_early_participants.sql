CREATE TABLE early_participant_keys (
  version smallint PRIMARY KEY CHECK (version > 0),
  verifier char(64) NOT NULL CHECK (verifier ~ '^[0-9a-f]{64}$')
);
CREATE TABLE early_participants (
  key_version smallint NOT NULL REFERENCES early_participant_keys(version),
  contact_digest char(64) NOT NULL CHECK (contact_digest ~ '^[0-9a-f]{64}$'),
  offer_version text NOT NULL DEFAULT 'prelaunch-v1' CHECK (offer_version='prelaunch-v1'),
  consent_version text NOT NULL CHECK (consent_version='launch-notice-v1'),
  registered_at timestamptz NOT NULL,
  consented_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  claimed_user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  PRIMARY KEY (key_version,contact_digest),
  CHECK (claimed_user_id IS NULL OR claimed_at IS NOT NULL)
);
REVOKE ALL ON early_participants, early_participant_keys FROM PUBLIC;
