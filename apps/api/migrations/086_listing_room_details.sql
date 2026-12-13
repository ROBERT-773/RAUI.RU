INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, a.kind
FROM categories c CROSS JOIN (VALUES
  ('room_details', 'Площади и планировка комнат', 'string'),
  ('living_area', 'Жилая площадь, м²', 'number'),
  ('kitchen_area', 'Площадь кухни, м²', 'number')
) AS a(code, name, kind)
WHERE c.code IN ('apartment', 'room', 'aparthotel', 'new_build', 'secondary', 'house', 'townhouse')
ON CONFLICT (category_code, code) DO NOTHING;
