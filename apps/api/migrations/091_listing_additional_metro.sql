INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT original.category_code, field.code, field.name, field.kind
FROM attribute_definitions original CROSS JOIN (VALUES
  ('metro_3', 'Третья станция метро или МЦД', 'string'),
  ('metro_3_walk_minutes', 'До третьей станции пешком, мин', 'number'),
  ('metro_3_transit_minutes', 'До третьей станции на транспорте, мин', 'number'),
  ('metro_4', 'Четвёртая станция метро или МЦД', 'string'),
  ('metro_4_walk_minutes', 'До четвёртой станции пешком, мин', 'number'),
  ('metro_4_transit_minutes', 'До четвёртой станции на транспорте, мин', 'number')
) AS field(code, name, kind)
WHERE original.code = 'metro'
  AND original.category_code IN ('apartment', 'secondary', 'new_build')
ON CONFLICT (category_code, code) DO NOTHING;
