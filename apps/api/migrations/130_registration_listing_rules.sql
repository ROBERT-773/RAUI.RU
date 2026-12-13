CREATE TABLE registration_listing_rule_acceptances (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rules_version text NOT NULL CHECK (rules_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id,rules_version)
);
