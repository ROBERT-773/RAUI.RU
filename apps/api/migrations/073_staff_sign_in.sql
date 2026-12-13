-- One short-lived first-factor proof per enrolled authenticator.
ALTER TABLE staff_totp_factors
 ADD COLUMN login_ticket_digest text UNIQUE,
 ADD COLUMN login_credentials_digest text,
 ADD COLUMN login_expires_at timestamptz,
 ADD CONSTRAINT staff_login_ticket_complete CHECK (
   (login_ticket_digest IS NULL AND login_credentials_digest IS NULL AND login_expires_at IS NULL)
   OR (activated_at IS NOT NULL AND login_ticket_digest IS NOT NULL
       AND login_credentials_digest IS NOT NULL AND login_expires_at IS NOT NULL)
 );
