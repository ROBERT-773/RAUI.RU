INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category IN ('house','townhouse')
  AND jsonb_typeof(published.attributes->'land_area')='number'
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
