-- Keep only a coarse device label and the trusted connection address on live sessions.
-- Existing sessions deliberately have neither value.
ALTER TABLE sessions
  ADD COLUMN login_device varchar(80),
  ADD COLUMN login_ip inet;

CREATE INDEX sessions_login_details_expiry ON sessions(expires_at)
  WHERE login_ip IS NOT NULL OR login_device IS NOT NULL;

-- All revocation paths (including password resets and administration) clear these fields.
CREATE FUNCTION clear_session_login_details() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.login_device := NULL;
  NEW.login_ip := NULL;
  RETURN NEW;
END $$;

CREATE TRIGGER clear_session_login_details
  BEFORE UPDATE OF revoked_at, expires_at ON sessions
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL OR NEW.expires_at <= clock_timestamp())
  EXECUTE FUNCTION clear_session_login_details();
