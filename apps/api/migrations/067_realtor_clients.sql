CREATE TABLE realtor_client_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  buyer_id uuid REFERENCES users(id) ON DELETE CASCADE,
  manual_name text,
  CHECK ((buyer_id IS NOT NULL AND manual_name IS NULL) OR
         (buyer_id IS NULL AND manual_name IS NOT NULL AND length(trim(manual_name)) BETWEEN 1 AND 200)),
  UNIQUE (agent_id, buyer_id)
);

CREATE TABLE realtor_client_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES realtor_client_profiles(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','active','archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE (profile_id, listing_id)
);

CREATE INDEX realtor_client_objects_profile_page ON realtor_client_objects(profile_id,id);

-- Capture new conversations in the same transaction, including from earlier API versions.
CREATE FUNCTION realtor_client_from_inquiry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE client_profile uuid;
BEGIN
  INSERT INTO realtor_client_profiles(agent_id,buyer_id)
    VALUES(NEW.seller_id,NEW.buyer_id)
    ON CONFLICT (agent_id,buyer_id) DO UPDATE SET buyer_id=EXCLUDED.buyer_id
    RETURNING id INTO client_profile;
  INSERT INTO realtor_client_objects(profile_id,listing_id) VALUES(client_profile,NEW.listing_id)
    ON CONFLICT (profile_id,listing_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER realtor_client_inquiry AFTER INSERT ON inquiry_threads
  FOR EACH ROW EXECUTE FUNCTION realtor_client_from_inquiry();

INSERT INTO realtor_client_profiles(agent_id,buyer_id)
  SELECT DISTINCT seller_id,buyer_id FROM inquiry_threads
  ON CONFLICT (agent_id,buyer_id) DO NOTHING;
INSERT INTO realtor_client_objects(profile_id,listing_id)
  SELECT p.id,t.listing_id FROM inquiry_threads t JOIN realtor_client_profiles p
    ON p.agent_id=t.seller_id AND p.buyer_id=t.buyer_id
  ON CONFLICT (profile_id,listing_id) DO NOTHING;
