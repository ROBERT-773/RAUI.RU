-- Only the author can confirm a live offer. Existing listings start unconfirmed.
ALTER TABLE listings ADD COLUMN availability_confirmed_at timestamptz;

CREATE FUNCTION clear_listing_availability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'published' OR OLD.status <> 'published'
     OR (NEW.seller_id, NEW.organization_id, NEW.property_id, NEW.source_id,
         NEW.deal_type, NEW.title, NEW.description, NEW.price, NEW.terms)
       IS DISTINCT FROM
        (OLD.seller_id, OLD.organization_id, OLD.property_id, OLD.source_id,
         OLD.deal_type, OLD.title, OLD.description, OLD.price, OLD.terms)
  THEN
    NEW.availability_confirmed_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER reset_listing_availability BEFORE UPDATE ON listings
  FOR EACH ROW WHEN (OLD.availability_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION clear_listing_availability();
