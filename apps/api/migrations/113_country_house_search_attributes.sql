INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES
  ('house', 'terrace', 'Терраса', 'boolean', '[]'::jsonb),
  ('townhouse', 'terrace', 'Терраса', 'boolean', '[]'::jsonb),
  ('house', 'country_house_use', 'Назначение дома', 'enum', '["seasonal", "permanent"]'::jsonb),
  ('townhouse', 'country_house_use', 'Назначение дома', 'enum', '["seasonal", "permanent"]'::jsonb)
ON CONFLICT (category_code, code) DO NOTHING;

-- Older offers keep their original values, including explicit false.
INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category IN ('house', 'townhouse')
  AND (
    jsonb_typeof(published.attributes->'bathhouse')='boolean'
    OR jsonb_typeof(published.attributes->'swimming_pool')='boolean'
    OR jsonb_typeof(published.attributes->'terrace')='boolean'
    OR published.attributes->>'country_house_use' IN ('seasonal', 'permanent')
  )
ON CONFLICT (listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
