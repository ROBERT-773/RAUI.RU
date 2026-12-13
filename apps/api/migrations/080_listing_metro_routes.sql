INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT original.category_code, field.code, field.name, field.kind
FROM attribute_definitions original CROSS JOIN (VALUES
 ('metro_transit_minutes','До метро на транспорте, мин','number'),
 ('additional_metro','Дополнительная станция метро','string'),
 ('additional_metro_walk_minutes','До дополнительной станции пешком, мин','number'),
 ('additional_metro_transit_minutes','До дополнительной станции на транспорте, мин','number')
) field(code,name,kind)
WHERE original.code='metro'
ON CONFLICT(category_code,code) DO NOTHING;
