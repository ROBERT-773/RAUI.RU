CREATE TABLE password_recovery_codes (
  id uuid PRIMARY KEY,
  channel text NOT NULL CHECK (channel IN ('phone', 'email')),
  destination_digest text NOT NULL CHECK (length(destination_digest)=64),
  browser_digest text NOT NULL CHECK (length(browser_digest)=64),
  request_digest text NOT NULL CHECK (length(request_digest)=64),
  code_digest text NOT NULL CHECK (length(code_digest)=64),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  credential_digest text CHECK (credential_digest IS NULL OR length(credential_digest)=64),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 3),
  locked_until timestamptz,
  grant_digest text UNIQUE CHECK (grant_digest IS NULL OR length(grant_digest)=64),
  grant_expires_at timestamptz,
  consumed_at timestamptz,
  UNIQUE (browser_digest,request_digest)
);

CREATE INDEX password_recovery_codes_destination_recent
  ON password_recovery_codes(destination_digest,created_at DESC);
CREATE INDEX password_recovery_codes_active_lock
  ON password_recovery_codes(destination_digest,locked_until DESC)
  WHERE locked_until IS NOT NULL;
CREATE INDEX password_recovery_codes_retention
  ON password_recovery_codes(created_at);
