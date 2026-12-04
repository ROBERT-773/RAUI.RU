-- Preserve verified-primary privileges. The manual listing exception is specific
-- to the approved professional, this listing, and a still-owned additional phone.
CREATE FUNCTION listing_publication_phone(users,listings)
RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT ($1).phone_verified_at IS NOT NULL OR (
    ($1).role IN ('agent','agency') AND ($1).registration_approval_state='approved'
    AND ($1).email_verified_at IS NOT NULL AND ($2).seller_id=($1).id
    AND EXISTS(SELECT 1 FROM listing_sources source WHERE source.id=($2).source_id
               AND source.kind IN ('direct','agency','developer'))
    AND EXISTS(SELECT 1 FROM listing_contact_phones selection
      JOIN seller_contact_phones phone ON (phone.user_id,phone.id)=(selection.seller_id,selection.phone_id)
      WHERE selection.listing_id=($2).id AND selection.seller_id=($1).id AND phone.slot IN (1,2))
  )
$$;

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
AND u.active AND u.email_verified_at IS NOT NULL AND listing_publication_phone(u,l)
AND u.role IN ('owner','agent','agency','developer','admin')
AND (l.organization_id IS NULL OR EXISTS(SELECT 1 FROM organizations o JOIN memberships m ON m.organization_id=o.id
 WHERE o.id=l.organization_id AND o.active AND m.user_id=l.seller_id AND m.active));

-- A cascade withdrawing a selected phone must invalidate the search document and
-- the recorded listing version used by subscriptions, including after restoration.
CREATE FUNCTION revise_public_listing_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND ROW(NEW.listing_id,NEW.seller_id,NEW.phone_id)
    IS NOT DISTINCT FROM ROW(OLD.listing_id,OLD.seller_id,OLD.phone_id) THEN RETURN NULL; END IF;
  UPDATE listings l SET version=version+1,updated_at=clock_timestamp()
   FROM users u,listing_sources s
   WHERE l.id IN ((to_jsonb(NEW)->>'listing_id')::uuid,(to_jsonb(OLD)->>'listing_id')::uuid)
     AND l.status='published' AND u.id=l.seller_id AND u.role IN ('agent','agency')
     AND u.phone_verified_at IS NULL AND s.id=l.source_id AND s.kind IN ('direct','agency','developer');
  RETURN NULL;
END $$;
CREATE TRIGGER selected_phone_public_visibility AFTER INSERT OR UPDATE OR DELETE ON listing_contact_phones
  FOR EACH ROW EXECUTE FUNCTION revise_public_listing_contact();

-- The original seller generation treats all seller roles as one set. Losing the
-- eligible professional role or approval now matters for email-only publication.
CREATE FUNCTION revise_email_seller_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO subscription_visibility_generations(kind,identity,generation)
  VALUES('seller',NEW.id::text,nextval('subscription_visibility_generation_seq'))
  ON CONFLICT(kind,identity) DO UPDATE SET generation=excluded.generation;
  RETURN NULL;
END $$;
CREATE TRIGGER email_seller_public_visibility AFTER UPDATE OF role,registration_approval_state ON users
  FOR EACH ROW WHEN (NEW.phone_verified_at IS NULL AND OLD.phone_verified_at IS NULL
    AND ((NEW.role IN ('agent','agency') AND NEW.registration_approval_state='approved')
      IS DISTINCT FROM (OLD.role IN ('agent','agency') AND OLD.registration_approval_state='approved')))
  EXECUTE FUNCTION revise_email_seller_visibility();

INSERT INTO search_jobs(listing_id)
SELECT l.id FROM listings l JOIN users u ON u.id=l.seller_id
WHERE l.status='published' AND u.active AND u.phone_verified_at IS NULL AND listing_publication_phone(u,l)
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
