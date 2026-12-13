INSERT INTO attribute_definitions(category_code, code, name, kind, options)
SELECT category, feature.code, feature.name, feature.kind, feature.options
FROM (VALUES ('apartment'), ('secondary'), ('new_build')) AS family(category)
CROSS JOIN (VALUES
  ('accessible_building_entrance', 'Безбарьерный вход в подъезд', 'boolean', '[]'::jsonb),
  ('accessible_unit_entrance', 'Безбарьерный вход в квартиру', 'boolean', '[]'::jsonb),
  ('accessible_elevator_90cm', 'Лифт с проёмом от 90 см', 'boolean', '[]'::jsonb),
  ('accessibility_lift_platform', 'Подъёмная платформа', 'boolean', '[]'::jsonb),
  ('entrance_door_width', 'Ширина входной двери', 'enum', '["cm_65_69", "cm_70_79", "cm_80_plus"]'::jsonb),
  ('bathroom_door_width', 'Ширина двери в санузел', 'enum', '["cm_62_64", "cm_65_69", "cm_70_79", "cm_80_plus"]'::jsonb),
  ('interior_door_width', 'Ширина межкомнатных дверей', 'enum', '["cm_62_64", "cm_65_69", "cm_70_79", "cm_80_plus"]'::jsonb)
) AS feature(code, name, kind, options)
ON CONFLICT (category_code, code) DO NOTHING;
