-- Missing values stay unknown for existing properties.
UPDATE attribute_definitions
SET options = options || '["Фермерское хозяйство"]'::jsonb
WHERE code='land_status' AND category_code IN ('house','townhouse','land')
  AND kind='enum' AND jsonb_typeof(options)='array'
  AND NOT (options ? 'Фермерское хозяйство');

INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, 'boolean'
FROM categories c
CROSS JOIN (VALUES
  ('intercom', 'Домофон'),
  ('concierge', 'Консьерж'),
  ('gated_territory', 'Закрытая территория')
) AS a(code, name)
WHERE c.code IN ('apartment', 'room', 'aparthotel', 'new_build', 'secondary')
ON CONFLICT (category_code, code) DO NOTHING;

INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, 'boolean'
FROM categories c
CROSS JOIN (VALUES
  ('electricity', 'Электричество'),
  ('gas_supply', 'Газ'),
  ('water_supply', 'Водоснабжение'),
  ('sewerage', 'Канализация')
) AS a(code, name)
WHERE c.code IN ('house', 'townhouse', 'land')
ON CONFLICT (category_code, code) DO NOTHING;

INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, 'boolean'
FROM categories c
CROSS JOIN (VALUES
  ('heating', 'Отопление'),
  ('garage_on_site', 'Гараж'),
  ('bathhouse', 'Баня'),
  ('swimming_pool', 'Бассейн')
) AS a(code, name)
WHERE c.code IN ('house', 'townhouse')
ON CONFLICT (category_code, code) DO NOTHING;
