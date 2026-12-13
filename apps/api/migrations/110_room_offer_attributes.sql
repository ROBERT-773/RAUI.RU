INSERT INTO attribute_definitions(category_code,code,name,kind)
VALUES
  ('room','rooms_in_apartment','Комнат в квартире','number'),
  ('room','rooms_for_rent','Комнат в аренду','number'),
  ('room','room_area','Площадь комнаты, м²','number')
ON CONFLICT (category_code,code) DO NOTHING;

INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category='room'
  AND published.attributes ?| ARRAY['rooms_in_apartment','rooms_for_rent','room_area']
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
