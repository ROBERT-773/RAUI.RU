INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, field.code, field.name, field.kind
FROM categories c CROSS JOIN (VALUES
  ('window_view', 'Вид из окон', 'string'),
  ('security', 'Охрана', 'boolean')
) AS field(code, name, kind)
WHERE c.code IN ('apartment', 'room', 'aparthotel', 'new_build', 'secondary', 'house', 'townhouse')
ON CONFLICT (category_code, code) DO NOTHING;
