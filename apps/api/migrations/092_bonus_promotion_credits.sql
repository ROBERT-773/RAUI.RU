CREATE TABLE bonus_promotion_balances (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  balance integer NOT NULL CHECK (balance >= 0),
  granted_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE bonus_promotion_activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES bonus_promotion_balances(user_id),
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('highlight', 'bump', 'showcase')),
  cost integer NOT NULL CHECK (cost > 0),
  started_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > started_at),
  region_code text CHECK (region_code ~ '^[a-z][a-z0-9_]{0,49}$'),
  CHECK ((kind = 'showcase') = (region_code IS NOT NULL))
);

CREATE INDEX bonus_promotion_listing_active_idx
  ON bonus_promotion_activations(listing_id, kind, ends_at DESC);
CREATE INDEX bonus_promotion_bump_time_idx
  ON bonus_promotion_activations(listing_id, started_at DESC)
  WHERE kind = 'bump';
CREATE INDEX bonus_promotion_showcase_region_idx
  ON bonus_promotion_activations(region_code, ends_at DESC)
  WHERE kind = 'showcase';

INSERT INTO bonus_promotion_balances(user_id, balance)
SELECT u.id, 10000 FROM users u
WHERE u.active AND u.registration_approval_state = 'approved'
  AND u.role IN ('owner', 'agent', 'agency', 'developer')
  AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM staff_permission_grants g WHERE g.user_id = u.id);
