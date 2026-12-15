-- Optional catalog entries only. Deal visibility is resolved by the shared listing schema.
INSERT INTO attribute_definitions(category_code, code, name, kind, required) VALUES
  ('apartment', 'ramp',          'Пандус',               'boolean', false),
  ('apartment', 'garbage_chute', 'Мусоропровод',         'boolean', false),
  ('apartment', 'barrier',       'Шлагбаум',             'boolean', false),
  ('apartment', 'car_free_yard', 'Двор без машин',       'boolean', false),
  ('apartment', 'bathtub',       'Ванна',                'boolean', false),
  ('apartment', 'shower',        'Душевая кабина',       'boolean', false),
  ('apartment', 'landline',      'Стационарный телефон', 'boolean', false)
ON CONFLICT (category_code, code) DO NOTHING;

-- A single overall answer is optional. Existing room_details stay intact.
INSERT INTO attribute_definitions(category_code, code, name, kind, options, required)
VALUES ('apartment', 'apartment_layout', 'Планировка квартиры', 'enum',
  '["Изолированная","Смежная","Смешанная","Свободная"]'::jsonb, false)
ON CONFLICT (category_code, code) DO NOTHING;
