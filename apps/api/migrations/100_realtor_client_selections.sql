ALTER TABLE realtor_client_profiles
  ADD COLUMN manual_phone text CHECK (
    manual_phone IS NULL OR (buyer_id IS NULL AND manual_phone ~ '^\+[1-9][0-9]{7,14}$')
  ),
  ADD COLUMN manual_comment text NOT NULL DEFAULT '' CHECK (length(manual_comment) <= 180),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);

CREATE INDEX realtor_client_profiles_agent_page ON realtor_client_profiles(agent_id, id);

CREATE TABLE realtor_client_selections (
  profile_id uuid NOT NULL REFERENCES realtor_client_profiles(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, listing_id)
);

CREATE INDEX realtor_client_selections_listing ON realtor_client_selections(listing_id);
