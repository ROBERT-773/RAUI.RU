INSERT INTO attribute_definitions(category_code, code, name, kind)
SELECT 'commercial', code, name, 'boolean'
FROM (VALUES
  ('commercial_has_car_wash', 'Автомойка'),
  ('commercial_has_auto_service', 'Автосервис'),
  ('commercial_has_pharmacy', 'Аптека'),
  ('commercial_has_tailor', 'Ателье'),
  ('commercial_has_atm', 'Банкомат'),
  ('commercial_has_pool', 'Бассейн'),
  ('commercial_has_buffet', 'Буфет'),
  ('commercial_has_exhibition_warehouse', 'Выставочно-складской комплекс'),
  ('commercial_has_hotel', 'Гостиница'),
  ('commercial_has_cafe', 'Кафе'),
  ('commercial_has_cinema', 'Кинотеатр'),
  ('commercial_has_conference_hall', 'Конференц-зал'),
  ('commercial_has_medical_center', 'Медицинский центр'),
  ('commercial_has_minimarket', 'Минимаркет'),
  ('commercial_has_notary', 'Нотариальная контора'),
  ('commercial_has_bank', 'Отделение банка'),
  ('commercial_has_park', 'Парк'),
  ('commercial_has_restaurant', 'Ресторан'),
  ('commercial_has_beauty_salon', 'Салон красоты'),
  ('commercial_has_warehouses', 'Складские помещения'),
  ('commercial_has_canteen', 'Столовая'),
  ('commercial_has_supermarket', 'Супермаркет'),
  ('commercial_has_shopping_area', 'Торговая зона'),
  ('commercial_has_fitness', 'Фитнес-центр'),
  ('commercial_has_photo_studio', 'Фотостудия'),
  ('commercial_has_reception', 'Центральный ресепшен')
) AS infrastructure(code, name)
ON CONFLICT (category_code, code) DO NOTHING;

INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
WHERE published.category='commercial'
  AND EXISTS (
    SELECT 1 FROM attribute_definitions infrastructure
    WHERE infrastructure.category_code='commercial'
      AND left(infrastructure.code, 15)='commercial_has_'
      AND infrastructure.code<>'commercial_has_parking'
      AND published.attributes ? infrastructure.code
  )
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
