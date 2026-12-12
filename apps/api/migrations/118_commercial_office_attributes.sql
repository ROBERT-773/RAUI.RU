INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES
  ('commercial', 'commercial_building_use', 'Назначение здания', 'enum',
    '["business_center", "office_building", "administrative_building", "mixed_use", "flexible_use", "residential_building", "mansion"]'::jsonb),
  ('commercial', 'commercial_access', 'Доступ', 'enum', '["open", "passes"]'::jsonb),
  ('commercial', 'commercial_has_parking', 'Парковка на объекте', 'boolean', '[]'::jsonb),
  ('commercial', 'furniture', 'Мебель', 'boolean', '[]'::jsonb)
ON CONFLICT (category_code, code) DO NOTHING;

UPDATE attribute_definitions AS definition
SET options = definition.options || (
  SELECT COALESCE(jsonb_agg(extra.label ORDER BY extra.position), '[]'::jsonb)
  FROM (VALUES
    (1, 'Офисная отделка'),
    (2, 'Требуется капитальный ремонт'),
    (3, 'Требуется косметический ремонт')
  ) AS extra(position, label)
  WHERE NOT (definition.options ? extra.label)
)
WHERE definition.category_code='commercial' AND definition.code='commercial_finish'
  AND definition.kind='enum';

-- Only reindex already declared values. Old offers keep unknown amenities.
INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category='commercial'
  AND published.attributes ?| ARRAY['commercial_building_use','commercial_access','commercial_has_parking']
ON CONFLICT (listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
