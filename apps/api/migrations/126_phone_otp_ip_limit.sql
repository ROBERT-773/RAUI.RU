ALTER TABLE phone_otp_send_events ADD COLUMN ip_digest text
  CHECK (ip_digest IS NULL OR ip_digest ~ '^[0-9a-f]{64}$');

CREATE INDEX phone_otp_send_events_ip_created
  ON phone_otp_send_events(ip_digest, created_at)
  WHERE ip_digest IS NOT NULL;
