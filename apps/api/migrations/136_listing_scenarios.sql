-- Additive. Existing options and saved attributes keep their original keys.
WITH additions (code, options) AS (VALUES
 ('commercial_property_type', ARRAY['Общепит','Гостиница','Стрит-ритейл','Помещение в БЦ']),
 ('commercial_building_use', ARRAY['warehouse','shopping_center','standalone','street_retail']),
 ('commercial_building_class', ARRAY['C+'])
)
UPDATE attribute_definitions AS d SET options=d.options || (
 SELECT coalesce(jsonb_agg(x.val ORDER BY x.ord), '[]'::jsonb)
 FROM unnest(a.options) WITH ORDINALITY AS x(val,ord)
 WHERE NOT d.options ? x.val
)
FROM additions a WHERE d.category_code='commercial' AND d.code=a.code;

INSERT INTO attribute_definitions(category_code, code, name, kind, options)
VALUES ('commercial','commercial_wall_material','Материал стен','enum',
 '["Кирпич","Монолит","Монолит-кирпич","Панели","Блоки","Металл","Дерево","Сэндвич-панели","Другой"]'::jsonb)
ON CONFLICT (category_code,code) DO NOTHING;

INSERT INTO attribute_definitions(category_code, code, name, kind, options)
SELECT 'commercial',code,name,kind,options FROM attribute_definitions
WHERE category_code='land' AND code IN
 ('land_category','land_status','land_access','land_shape','electricity','water_supply','sewerage','gas_supply')
ON CONFLICT (category_code,code) DO NOTHING;

INSERT INTO attribute_definitions(category_code,code,name,kind) VALUES
 ('commercial','commercial_center_name','Название центра','string'),
 ('commercial','commercial_workplaces','Рабочих мест','number'),
 ('commercial','commercial_room_count','Помещений','number'),
 ('commercial','commercial_legal_address','Юридический адрес','boolean'),
 ('commercial','commercial_power_kw','Электрическая мощность, кВт','number'),
 ('commercial','commercial_showcase','Витринные окна','boolean'),
 ('commercial','commercial_front_line','Первая линия','boolean'),
 ('commercial','commercial_water_points','Мокрых точек','number'),
 ('commercial','commercial_loading','Зона погрузки','boolean'),
 ('commercial','commercial_hotel_rooms','Номеров в гостинице','number'),
 ('commercial','commercial_ventilation','Вентиляция и вытяжка','boolean'),
 ('commercial','commercial_equipped','Оборудование в комплекте','boolean'),
 ('commercial','commercial_tenants','Есть действующие арендаторы','boolean'),
 ('commercial','commercial_business_kind','Вид бизнеса','string'),
 ('commercial','commercial_business_assets','Что входит в сделку','string'),
 ('commercial','land_area','Площадь участка, м²','number'),
 ('parking','parking_inspection_pit','Смотровая яма','boolean'),
 ('parking','parking_pass','Въезд по пропуску','boolean')
ON CONFLICT (category_code,code) DO NOTHING;
