INSERT INTO attribute_definitions(category_code, code, name, kind, options, required)
SELECT c.code, d.code, d.name, 'enum', d.options, false
FROM categories c CROSS JOIN (VALUES
  ('water_source','Источник воды','["Центральная","Скважина","Колодец"]'::jsonb),
  ('sewerage_type','Тип канализации','["Центральная","Септик","Выгребная яма"]'::jsonb)
) AS d(code,name,options)
WHERE c.code IN ('house','townhouse','land')
ON CONFLICT (category_code,code) DO NOTHING;
