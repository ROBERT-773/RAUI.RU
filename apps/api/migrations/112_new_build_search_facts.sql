INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES
  ('new_build', 'new_build_completion_status', 'Статус сдачи', 'enum', '["under_construction", "completed"]'::jsonb),
  ('new_build', 'new_build_completion_year', 'Плановый год сдачи', 'number', '[]'::jsonb),
  ('new_build', 'new_build_completion_quarter', 'Плановый квартал сдачи', 'number', '[]'::jsonb),
  ('new_build', 'new_build_finish', 'Отделка новостройки', 'enum', '["none", "pre_fine", "fine", "fine_with_furniture"]'::jsonb)
ON CONFLICT (category_code, code) DO NOTHING;

CREATE VIEW listing_new_build_facts AS
SELECT
  l.id AS listing_id,
  COALESCE(b.completion_status, CASE
    WHEN p.attributes->>'new_build_completion_status' IN ('under_construction', 'completed')
    THEN p.attributes->>'new_build_completion_status' END) AS completion_status,
  CASE
    WHEN EXTRACT(YEAR FROM b.completion_date) BETWEEN 1900 AND 2200
    THEN EXTRACT(YEAR FROM b.completion_date)::int
    WHEN jsonb_typeof(p.attributes->'new_build_completion_year')='number'
      AND p.attributes->>'new_build_completion_year' ~ '^(19[0-9]{2}|20[0-9]{2}|21[0-9]{2}|2200)$'
    THEN (p.attributes->>'new_build_completion_year')::int
  END AS completion_year,
  CASE
    WHEN EXTRACT(YEAR FROM b.completion_date) BETWEEN 1900 AND 2200
    THEN EXTRACT(QUARTER FROM b.completion_date)::int
    WHEN jsonb_typeof(p.attributes->'new_build_completion_year')='number'
      AND p.attributes->>'new_build_completion_year' ~ '^(19[0-9]{2}|20[0-9]{2}|21[0-9]{2}|2200)$'
      AND jsonb_typeof(p.attributes->'new_build_completion_quarter')='number'
      AND p.attributes->>'new_build_completion_quarter' ~ '^[1-4]$'
    THEN (p.attributes->>'new_build_completion_quarter')::int
  END AS completion_quarter,
  CASE
    WHEN p.attributes->>'new_build_finish' IN ('none', 'pre_fine', 'fine', 'fine_with_furniture')
    THEN p.attributes->>'new_build_finish'
  END AS finish
FROM listings l
JOIN properties p ON p.id=l.property_id
LEFT JOIN buildings b ON b.id=p.building_id
WHERE l.deal_type='sale' AND p.category_code='new_build';

-- Linked old offers can already have an explicit date on their building.
INSERT INTO search_jobs(listing_id)
SELECT listing_id FROM listing_new_build_facts
WHERE completion_year IS NOT NULL OR completion_status IS NOT NULL OR finish IS NOT NULL
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
