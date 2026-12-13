CREATE TABLE realtor_client_notes (
  profile_id uuid NOT NULL REFERENCES realtor_client_profiles(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  -- Clear the content on deletion and reserve the identifier against a delayed retry.
  text text CHECK (text IS NULL OR length(text) BETWEEN 1 AND 1500),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (profile_id, id)
);

CREATE INDEX realtor_client_notes_page
  ON realtor_client_notes(profile_id, created_at DESC, id DESC) WHERE text IS NOT NULL;
