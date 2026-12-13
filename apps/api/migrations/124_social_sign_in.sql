CREATE TABLE auth_social_flows (
  state_digest text PRIMARY KEY CHECK (length(state_digest) = 64),
  browser_digest text NOT NULL CHECK (length(browser_digest) = 64),
  provider text NOT NULL CHECK (provider IN ('vk', 'telegram', 'google')),
  verifier text NOT NULL CHECK (length(verifier) = 43),
  nonce text NOT NULL CHECK (length(nonce) = 43),
  expires_at timestamptz NOT NULL
);

CREATE INDEX auth_social_flows_expiry ON auth_social_flows(expires_at);

CREATE TABLE auth_social_identities (
  provider text NOT NULL CHECK (provider IN ('vk', 'telegram', 'google')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject),
  UNIQUE (user_id, provider)
);

CREATE TABLE auth_social_profiles (
  proof_digest text PRIMARY KEY CHECK (length(proof_digest) = 64),
  provider text NOT NULL CHECK (provider IN ('vk', 'telegram', 'google')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  given_name text CHECK (length(given_name) <= 100),
  family_name text CHECK (length(family_name) <= 100),
  display_name text CHECK (length(display_name) <= 100),
  suggested_email text CHECK (length(suggested_email) <= 254 AND suggested_email = lower(suggested_email)),
  picture text CHECK (length(picture) <= 1500),
  signed_in_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX auth_social_profiles_expiry ON auth_social_profiles(expires_at);
