CREATE TABLE newsletter_consent_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_digest bytea NOT NULL CHECK (octet_length(recipient_digest) = 32),
  consent_version text NOT NULL CHECK (consent_version <> ''),
  granted boolean NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX newsletter_consent_events_latest
  ON newsletter_consent_events(user_id, id DESC);

CREATE FUNCTION revoke_newsletter_consent_on_email_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO newsletter_consent_events(user_id, recipient_digest, consent_version, granted)
    SELECT NEW.id, latest.recipient_digest, latest.consent_version, false
    FROM (
      SELECT recipient_digest, consent_version, granted
      FROM newsletter_consent_events WHERE user_id = NEW.id ORDER BY id DESC LIMIT 1
    ) latest WHERE latest.granted;
  RETURN NEW;
END;
$$;

CREATE TRIGGER revoke_newsletter_consent_on_email_change
  AFTER UPDATE OF email ON users
  FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION revoke_newsletter_consent_on_email_change();
