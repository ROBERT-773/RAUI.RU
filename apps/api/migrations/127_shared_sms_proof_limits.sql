ALTER TABLE password_recovery_codes
  ADD COLUMN sms_destination_digest text CHECK (
    sms_destination_digest IS NULL OR (channel = 'phone' AND sms_destination_digest ~ '^[0-9a-f]{64}$')
  );
