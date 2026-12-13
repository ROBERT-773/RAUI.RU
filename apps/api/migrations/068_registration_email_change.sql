ALTER TABLE auth_challenges DROP CONSTRAINT auth_challenges_purpose_check;
ALTER TABLE auth_challenges ADD CONSTRAINT auth_challenges_purpose_check
  CHECK (purpose IN ('email','phone','reset','email_change'));

CREATE UNIQUE INDEX auth_one_pending_email_change ON auth_challenges(user_id)
  WHERE purpose='email_change' AND used_at IS NULL;
CREATE INDEX auth_email_change_delivery ON auth_challenges(destination,created_at)
  WHERE purpose='email_change';

CREATE FUNCTION invalidate_registration_email_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE auth_challenges SET used_at=clock_timestamp()
  WHERE user_id=NEW.id AND used_at IS NULL AND (
    purpose='email_change' OR (OLD.email IS DISTINCT FROM NEW.email AND purpose IN ('email','reset'))
  );
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_registration_email_change
AFTER UPDATE OF email,password_hash,phone,phone_verified_at,phone_sign_in_enrolled_at,active,role,registration_approval_state ON users
FOR EACH ROW WHEN (
  (OLD.email,OLD.password_hash,OLD.phone,OLD.phone_verified_at,OLD.phone_sign_in_enrolled_at,OLD.active,OLD.role,OLD.registration_approval_state)
  IS DISTINCT FROM
  (NEW.email,NEW.password_hash,NEW.phone,NEW.phone_verified_at,NEW.phone_sign_in_enrolled_at,NEW.active,NEW.role,NEW.registration_approval_state)
) EXECUTE FUNCTION invalidate_registration_email_change();
