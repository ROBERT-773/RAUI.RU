-- The existing land_status stores permitted uses. Keep its saved values intact.
INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES
  ('land', 'land_category', 'Категория земли', 'enum',
    '["settlement","agricultural","industrial","protected","forest","water","reserve"]'::jsonb),
  ('land', 'land_access', 'Подъезд к участку', 'enum',
    '["asphalt","gravel","dirt","none"]'::jsonb),
  ('land', 'land_shape', 'Форма участка', 'enum',
    '["rectangular","square","irregular","other"]'::jsonb),
  ('land', 'bathhouse', 'Баня', 'boolean', '[]'::jsonb),
  ('land', 'swimming_pool', 'Бассейн', 'boolean', '[]'::jsonb),
  ('land', 'terrace', 'Терраса', 'boolean', '[]'::jsonb),
  ('land', 'security', 'Охрана', 'boolean', '[]'::jsonb),
  ('parking', 'security', 'Охрана', 'boolean', '[]'::jsonb),
  ('parking', 'ventilation', 'Вентиляция', 'boolean', '[]'::jsonb)
ON CONFLICT (category_code, code) DO NOTHING;

INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT c.code, a.code, a.name, 'boolean'
FROM categories c
CROSS JOIN (VALUES
  ('barbecue', 'Мангал'),
  ('gazebo', 'Беседка'),
  ('fence', 'Забор')
) AS a(code, name)
WHERE c.code IN ('house', 'townhouse', 'land')
ON CONFLICT (category_code, code) DO NOTHING;
