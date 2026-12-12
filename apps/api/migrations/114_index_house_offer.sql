INSERT INTO search_jobs(listing_id)
SELECT published.id
FROM public_search_listings published
JOIN listings l ON l.id=published.id
WHERE published.category='house' AND published.deal_type IN ('sale', 'long_rent')
  AND l.terms->>'houseOffer' IN ('whole', 'part')
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
