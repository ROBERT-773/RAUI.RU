INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, a.kind
FROM categories c CROSS JOIN (VALUES
  ('balcony_count', 'Балконы', 'number'),
  ('loggia_count', 'Лоджии', 'number')
) AS a(code, name, kind)
WHERE c.code IN ('apartment', 'secondary', 'new_build')
ON CONFLICT (category_code, code) DO NOTHING;
