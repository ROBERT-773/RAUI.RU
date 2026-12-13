INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES
  ('parking', 'parking_unit_type', 'Тип объекта', 'enum', '["garage", "parking_space", "box"]'::jsonb),
  ('parking', 'parking_facility_type', 'Вид паркинга', 'enum', '["ground", "multilevel", "underground"]'::jsonb),
  ('parking', 'parking_status', 'Статус', 'enum', '["owned", "cooperative", "negotiable"]'::jsonb),
  ('parking', 'electricity', 'Электричество', 'boolean', '[]'::jsonb),
  ('parking', 'water_supply', 'Водоснабжение', 'boolean', '[]'::jsonb),
  ('parking', 'heating', 'Отопление', 'boolean', '[]'::jsonb),
  ('parking', 'fire_suppression', 'Пожаротушение', 'boolean', '[]'::jsonb)
ON CONFLICT (category_code, code) DO NOTHING;

-- Keep an absent attribute unknown, including for previously published parking offers.
INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category='parking'
  AND (
    published.attributes->>'parking_unit_type' IN ('garage', 'parking_space', 'box')
    OR published.attributes->>'parking_facility_type' IN ('ground', 'multilevel', 'underground')
    OR published.attributes->>'parking_status' IN ('owned', 'cooperative', 'negotiable')
    OR jsonb_typeof(published.attributes->'electricity')='boolean'
    OR jsonb_typeof(published.attributes->'water_supply')='boolean'
    OR jsonb_typeof(published.attributes->'heating')='boolean'
    OR jsonb_typeof(published.attributes->'fire_suppression')='boolean'
  )
ON CONFLICT (listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
