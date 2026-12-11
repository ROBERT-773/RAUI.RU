CREATE TABLE account_notebook_notes (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  -- Keep the ID of a deleted note so a delayed create retry cannot recreate it.
  text text CHECK (text IS NULL OR length(text) BETWEEN 1 AND 1500),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX account_notebook_notes_page
  ON account_notebook_notes(user_id, created_at DESC, id DESC) WHERE text IS NOT NULL;
