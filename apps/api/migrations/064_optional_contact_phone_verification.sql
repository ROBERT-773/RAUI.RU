ALTER TABLE seller_contact_phones
  ALTER COLUMN verified_at DROP NOT NULL,
  ADD CONSTRAINT seller_primary_phone_verified CHECK (slot <> 0 OR verified_at IS NOT NULL);
