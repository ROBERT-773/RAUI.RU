CREATE FUNCTION public_search_photo(kind text, state text, variants jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT kind='photo' AND state='ready'
    AND jsonb_typeof(variants->'small'->'key')='string'
    AND btrim(variants->'small'->>'key')<>''
    AND variants->'small'->>'mime' IN ('image/webp','image/jpeg','image/png','image/avif')
$$;

CREATE FUNCTION dirty_search_public_photo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_listing uuid;
  new_listing uuid;
BEGIN
  IF TG_OP <> 'INSERT' AND public_search_photo(OLD.kind,OLD.state,OLD.variants) THEN
    old_listing := OLD.listing_id;
  END IF;
  IF TG_OP <> 'DELETE' AND public_search_photo(NEW.kind,NEW.state,NEW.variants) THEN
    new_listing := NEW.listing_id;
  END IF;
  IF old_listing IS DISTINCT FROM new_listing THEN
    INSERT INTO search_jobs(listing_id)
    SELECT DISTINCT candidate.listing_id
    FROM (VALUES (old_listing), (new_listing)) AS candidate(listing_id)
    WHERE candidate.listing_id IS NOT NULL
    ORDER BY candidate.listing_id
    ON CONFLICT(listing_id) DO UPDATE
    SET revision=nextval('search_revision'),updated_at=now();
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER search_public_photos
AFTER INSERT OR UPDATE OF listing_id,kind,state,variants OR DELETE ON media
FOR EACH ROW EXECUTE FUNCTION dirty_search_public_photo();
