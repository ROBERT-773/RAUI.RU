INSERT INTO attribute_definitions(category_code, code, name, kind, options)
SELECT category, code, name, kind, options
FROM (VALUES ('house'), ('townhouse')) AS categories(category)
CROSS JOIN (VALUES
  ('country_house_material', 'Материал дома', 'enum',
    '["brick", "wood", "monolithic", "panel", "frame", "aerated_concrete", "gas_silicate", "foam_concrete"]'::jsonb),
  ('country_heating_type', 'Тип отопления', 'enum',
    '["central_gas", "coal", "stove", "fireplace", "electric", "autonomous_gas", "diesel", "solid_fuel_boiler", "none"]'::jsonb),
  ('country_bedroom_count', 'Количество спален', 'number', '[]'::jsonb),
  ('country_indoor_bathroom', 'Санузел в доме', 'boolean', '[]'::jsonb)
) AS fields(code, name, kind, options)
ON CONFLICT (category_code, code) DO NOTHING;

INSERT INTO attribute_definitions(category_code, code, name, kind, options)
SELECT category, 'country_gas_source', 'Газоснабжение', 'enum',
  '["connected", "connection_possible", "gasholder", "none"]'::jsonb
FROM (VALUES ('house'), ('townhouse'), ('land')) AS categories(category)
ON CONFLICT (category_code, code) DO NOTHING;

UPDATE attribute_definitions
SET options = options || '["ДНП"]'::jsonb
WHERE code='land_status' AND category_code IN ('house','townhouse','land')
  AND kind='enum' AND NOT (options ? 'ДНП');

UPDATE attribute_definitions
SET options = options || '["Земля промназначения"]'::jsonb
WHERE code='land_status' AND category_code IN ('house','townhouse','land')
  AND kind='enum' AND NOT (options ? 'Земля промназначения');

-- Reindex existing facts without giving any offer default amenities.
INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE (
    published.category IN ('house','townhouse')
    AND published.attributes ?| ARRAY[
      'country_house_material','country_heating_type','country_bedroom_count',
      'country_indoor_bathroom','garage_on_site'
    ]
  ) OR (
    published.category IN ('house','townhouse','land')
    AND published.attributes ? 'country_gas_source'
  )
ON CONFLICT (listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
