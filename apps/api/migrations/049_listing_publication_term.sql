-- A term is an elapsed duration independent of the session time zone and DST.
CREATE FUNCTION listing_publication_expires_at(started_at timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT started_at + interval '720 hours'
$$;

-- Recover the last entry into publication where legacy history is available.
UPDATE listings l
SET published_at=COALESCE((
  SELECT h.created_at FROM listing_history h
  WHERE h.listing_id=l.id AND h.after_data->>'status'='published'
    AND h.before_data->>'status' IS DISTINCT FROM 'published'
  ORDER BY h.created_at DESC,h.id DESC LIMIT 1
), l.updated_at, l.created_at)
WHERE l.status='published' AND l.published_at IS NULL;

-- Older writers may publish without supplying a publication decision timestamp.
CREATE FUNCTION fill_missing_publication_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='published' AND NEW.published_at IS NULL THEN
    NEW.published_at := statement_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listings_fill_publication_start
  BEFORE INSERT OR UPDATE OF status,published_at ON listings
  FOR EACH ROW EXECUTE FUNCTION fill_missing_publication_start();
ALTER TABLE listings ADD CONSTRAINT published_listing_has_start
  CHECK(status <> 'published' OR published_at IS NOT NULL);

CREATE INDEX listings_publication_deadline ON listings(listing_publication_expires_at(published_at),id)
  WHERE status='published';

-- Expiry is a system action. All other history continues to require a user.
ALTER TABLE listing_history ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE listing_history ADD CONSTRAINT listing_history_system_expiry
  CHECK(actor_id IS NOT NULL OR event='listing.publication.expired');

CREATE OR REPLACE VIEW public_search_listings AS
SELECT l.id,l.title,l.description,l.price::float8 AS price,l.deal_type,l.published_at,
 p.category_code AS category,
 (p.attributes - 'rent_deposit' - 'rent_commission' - 'utilities_included' - 'guest_capacity' - 'rental_available_from' - 'rental_available_until' - 'rental_minimum_nights')
 || jsonb_strip_nulls(jsonb_build_object('floor',f.number,'building_year',EXTRACT(YEAR FROM b.completion_date)))
 || CASE WHEN l.deal_type IN ('long_rent','short_rent') AND jsonb_typeof(l.terms->'deposit')='number'
         THEN jsonb_build_object('rent_deposit',l.terms->'deposit') ELSE '{}'::jsonb END
 || CASE WHEN l.deal_type='long_rent' AND jsonb_typeof(l.terms->'commission')='number'
         THEN jsonb_build_object('rent_commission',l.terms->'commission') ELSE '{}'::jsonb END
 || CASE WHEN l.deal_type='long_rent' AND jsonb_typeof(l.terms->'utilitiesIncluded')='boolean'
         THEN jsonb_build_object('utilities_included',l.terms->'utilitiesIncluded') ELSE '{}'::jsonb END
 || CASE WHEN l.deal_type='short_rent' AND jsonb_typeof(l.terms->'guestCapacity')='number'
         AND (l.terms->>'guestCapacity') ~ '^[1-9][0-9]{0,3}$'
         THEN jsonb_build_object('guest_capacity',l.terms->'guestCapacity') ELSE '{}'::jsonb END
 || CASE WHEN l.deal_type='short_rent'
         AND l.terms->>'availableFrom' ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
         AND l.terms->>'availableUntil' ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
         AND l.terms->>'availableFrom' < l.terms->>'availableUntil'
         THEN jsonb_build_object(
           'rental_available_from',replace(l.terms->>'availableFrom','-','')::integer,
           'rental_available_until',replace(l.terms->>'availableUntil','-','')::integer,
           'rental_minimum_nights', CASE
             WHEN l.terms->>'minimumNights' ~ '^[1-9][0-9]{0,2}$'
             THEN (l.terms->>'minimumNights')::integer ELSE 1 END
         ) ELSE '{}'::jsonb END AS attributes,
 a.formatted AS address,a.locality,a.district,
 ST_X(a.point) AS longitude,ST_Y(a.point) AS latitude,a.point,
 u.role AS seller_type,s.kind AS source_type,
 CASE WHEN (p.attributes->>'area') ~ '^[0-9]+(\.[0-9]+)?$' THEN l.price::float8 / NULLIF((p.attributes->>'area')::float8,0) END AS price_per_m2,a.region_code
FROM listings l JOIN users u ON u.id=l.seller_id JOIN properties p ON p.id=l.property_id
JOIN addresses a ON a.id=p.address_id JOIN listing_sources s ON s.id=l.source_id
LEFT JOIN floors f ON f.id=p.floor_id LEFT JOIN buildings b ON b.id=p.building_id
WHERE l.status='published' AND listing_publication_expires_at(l.published_at) > statement_timestamp()
AND u.active AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
AND u.role IN ('owner','agent','agency','developer','admin')
AND (l.organization_id IS NULL OR EXISTS(SELECT 1 FROM organizations o JOIN memberships m ON m.organization_id=o.id
 WHERE o.id=l.organization_id AND o.active AND m.user_id=l.seller_id AND m.active));
