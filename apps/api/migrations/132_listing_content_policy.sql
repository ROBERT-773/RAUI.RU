-- Only a controlled review process may supply confirmed image signatures.
-- Never use an unverified upload, model guess or user report as an entry.
CREATE TABLE prohibited_listing_images (
  content_sha256 text PRIMARY KEY CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  category text NOT NULL CHECK (category IN ('extremism','weapons','drugs','adult_services','gambling','pyramid')),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

-- Keep sensitive connection data separate from user-visible history and general audit logs.
CREATE TABLE listing_policy_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  listing_id uuid NOT NULL REFERENCES listings(id),
  operation text NOT NULL CHECK (operation IN ('submission','edit','renewal','upload','edit_upload')),
  category text NOT NULL CHECK (category IN ('extremism','weapons','drugs','adult_services','gambling','pyramid','explicit_image','prohibited_image')),
  client_ip inet,
  account_blocked boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX listing_policy_actor ON listing_policy_events(actor_id,id DESC);
CREATE INDEX listing_policy_ip_time ON listing_policy_events(created_at) WHERE client_ip IS NOT NULL;
REVOKE ALL ON listing_policy_events, prohibited_listing_images FROM PUBLIC;
