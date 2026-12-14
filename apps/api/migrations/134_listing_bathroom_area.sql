-- Combined area of sanitary rooms, separate from the living room layout.
INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT code, 'bathroom_area', 'Площадь санузлов, м²', 'number'
FROM categories
WHERE code IN ('apartment', 'secondary', 'new_build', 'aparthotel', 'house', 'townhouse')
ON CONFLICT (category_code, code) DO NOTHING;
