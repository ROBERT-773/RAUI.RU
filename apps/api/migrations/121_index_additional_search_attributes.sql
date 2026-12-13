INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.attributes ?| ARRAY['additional_metro', 'metro_3', 'metro_4', 'metro_transit_minutes']
  OR (
    published.category IN ('apartment', 'secondary', 'new_build')
    AND published.attributes ?| ARRAY[
      'accessible_building_entrance',
      'accessible_unit_entrance',
      'accessible_elevator_90cm',
      'accessibility_lift_platform'
    ]
  )
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
