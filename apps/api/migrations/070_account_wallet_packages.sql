CREATE TABLE account_wallet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('top_up','placement','package','refund')),
  state text NOT NULL CHECK (state IN ('pending','posted','failed','cancelled')),
  amount_minor bigint NOT NULL,
  source_key text NOT NULL CHECK (length(trim(source_key)) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (CASE WHEN kind IN ('top_up','refund') THEN amount_minor > 0 ELSE amount_minor < 0 END),
  UNIQUE (user_id, source_key)
);
CREATE INDEX account_wallet_history_idx ON account_wallet_entries(user_id, created_at DESC, id DESC);

-- Store the terms granted to an account. Subsequent price or quota changes to a
-- future catalogue must not change an existing package's period or allowances.
CREATE TABLE account_placement_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  placements_total integer NOT NULL CHECK (placements_total >= 0),
  placements_used integer NOT NULL DEFAULT 0 CHECK (placements_used BETWEEN 0 AND placements_total),
  promotions_total integer NOT NULL DEFAULT 0 CHECK (promotions_total >= 0),
  promotions_used integer NOT NULL DEFAULT 0 CHECK (promotions_used BETWEEN 0 AND promotions_total),
  region text CHECK (length(trim(region)) BETWEEN 1 AND 180),
  property_type text CHECK (length(trim(property_type)) BETWEEN 1 AND 120),
  source_key text NOT NULL CHECK (length(trim(source_key)) BETWEEN 1 AND 240),
  CHECK (placements_total > 0 OR promotions_total > 0),
  UNIQUE (user_id, source_key)
);
CREATE INDEX account_packages_period_idx ON account_placement_packages(user_id, ends_at DESC, id DESC);
