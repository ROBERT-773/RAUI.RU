-- Private source records preserve legacy IDs and contact provenance across repeat imports.
CREATE TABLE legacy_registration_accounts (
  legacy_user_id bigint PRIMARY KEY CHECK (legacy_user_id > 0),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND email <> ''),
  display_name text NOT NULL,
  role_code integer NOT NULL,
  source_active boolean NOT NULL,
  registered_at timestamptz,
  contact_phones text[] NOT NULL DEFAULT '{}',
  avatar_reference text,
  account_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  linked_existing boolean NOT NULL DEFAULT false,
  imported_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE legacy_registration_accounts FROM PUBLIC;
