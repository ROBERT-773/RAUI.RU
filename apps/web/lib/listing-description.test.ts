import { expect, test } from 'vitest';
import {
  composeCopy,
  generationHint,
  type DescriptionFacts,
} from './listing-description';
import { descriptionError } from '@raui/config/listing-text';

const facts: DescriptionFacts = {
  title: 'Квартира рядом с парком',
  deal: 'long_rent',
  category: 'apartment',
  price: '92000',
  address: 'Москва, ул. Лобачевского, 8',
  attributes: {
    area: 48,
    rooms: 2,
    floor: 11,
    floors: 17,
    living_area: 30,
    kitchen_area: 12,
    loggia_count: 1,
    metro: 'Проспект Вернадского',
    metro_walk_minutes: 9,
  },
};

test('a private broker bonus does not affect the generated rental copy', () => {
  const withBonus = { ...facts, terms: { rentalPartnerBonusPercent: 37.25 } };
  expect(composeCopy(withBonus)).toEqual(composeCopy(facts));
});

test('description accepts a studio with no kitchen area and checks supplied values', () => {
  const attributes = { area: 35, rooms: 0, floor: 2, floors: 5 };
  const studio = { ...facts, category: 'aparthotel', attributes };
  expect(generationHint(studio)).toBeUndefined();
  expect(composeCopy(studio).text).not.toMatch(/кухн/iu);
  for (const kitchen_area of [0, '7,5', 35])
    expect(
      generationHint({
        ...studio,
        attributes: { ...attributes, kitchen_area },
      }),
    ).toBeUndefined();
  for (const kitchen_area of [-1, 36, 'abc'])
    expect(
      generationHint({
        ...studio,
        attributes: { ...attributes, kitchen_area },
      }),
    ).toMatch(/кухн/iu);
});

test('description readiness checks dependencies and rejects inconsistent measurements', () => {
  const ready = (category: string, attributes: Record<string, unknown>) =>
    generationHint({ ...facts, category, deal: 'sale', attributes });
  const room = {
    area: 70,
    room_area: 14,
    rooms_in_apartment: 3,
    floor: 4,
    floors: 17,
  };
  expect(ready('room', room)).toBeUndefined();
  expect(ready('room', { ...room, room_area: 80 })).toBeTruthy();
  expect(ready('room', { ...room, room_area: 0 })).toBeTruthy();
  expect(ready('room', { ...room, floor: 18 })).toBeTruthy();
  expect(
    ready('parking', { area: 15, parking_unit_type: 'garage' }),
  ).toBeUndefined();
  expect(
    ready('parking', { area: 15, parking_unit_type: 'parking_space' }),
  ).toBeTruthy();
  expect(
    ready('commercial', { area: 100, commercial_property_type: 'Офис' }),
  ).toContain('Тип здания');
  expect(
    ready('commercial', {
      area: 100,
      commercial_property_type: 'Готовый бизнес',
    }),
  ).toBeUndefined();
  expect(
    ready('commercial', {
      area: 100,
      commercial_property_type: 'Коммерческая земля',
    }),
  ).toContain('Разрешённое использование');
});

const flat = { area: 48, rooms: 2, kitchen_area: 9, floor: 3, floors: 12 };
const house = { area: 110, rooms: 4, floors: 2, land_area: 600 };
const examples = [
  ['apartment', 'двухкомнатная квартира', flat],
  [
    'room',
    'комната',
    { area: 72, room_area: 14, rooms_in_apartment: 3, floor: 3, floors: 12 },
  ],
  ['house', 'дом', house],
  ['townhouse', 'таунхаус', house],
  ['aparthotel', 'объект — двухкомнатные апартаменты', flat],
  [
    'commercial',
    'офис',
    {
      area: 120,
      commercial_property_type: 'Офис',
      commercial_building_use: 'business_center',
    },
  ],
  [
    'land',
    'земельный участок',
    { area: 900, land_category: 'settlement', land_status: 'ИЖС' },
  ],
  ['parking', 'гараж', { area: 18, parking_unit_type: 'garage' }],
] as const;

for (const [category, subject, attributes] of examples) {
  const rentAction = 'Сдаётся';
  const saleAction = 'Продаётся';
  const cases = [
    ['sale', saleAction, 'Цена — 9 200 000 ₽.', '9200000'],
    ['long_rent', rentAction, 'Аренда — 92 000 ₽ в месяц.', '92000'],
    [
      'short_rent',
      rentAction + ' посуточно',
      'Аренда — 4 200 ₽ в сутки.',
      '4200',
    ],
  ] as const;
  for (const [deal, action, closing, price] of cases) {
    if (
      deal === 'short_rent' &&
      ['commercial', 'land', 'parking'].includes(category)
    )
      continue;
    test(`${category} ${deal} starts with «${action} ${subject}» and uses the matching price period`, () => {
      const input = {
        ...facts,
        title: deal === 'sale' ? 'Сдаётся квартира' : 'Продаётся квартира',
        category,
        attributes,
        deal,
        price,
      };
      expect(generationHint(input)).toBeUndefined();
      const { title, text } = composeCopy(input);
      expect(title.startsWith(`${action} ${subject} `)).toBe(true);
      expect(text.startsWith(`${action} ${subject} площадью `)).toBe(true);
      expect(text.split('\n\n').at(-1)).toBe(closing);
      expect(title.includes('посуточно')).toBe(deal === 'short_rent');
      expect(text).not.toContain(deal === 'sale' ? rentAction : saleAction);
      if (category === 'room') expect(text).toContain('комната площадью 14 м²');
    });
  }
}

test('both fields use entered facts, not the old title or sample neighbourhood', () => {
  const { title, text } = composeCopy(facts);
  expect(title).toBe('Сдаётся двухкомнатная квартира 48 м² с лоджией');
  for (const fragment of [
    'Сдаётся двухкомнатная квартира площадью 48 м²',
    '11-м этаже 17-этажного дома',
    'жилая площадь — 30 м²',
    'кухня — 12 м²',
    '9 мин пешком',
    '92 000 ₽ в месяц',
  ])
    expect(text.toLowerCase()).toContain(fragment.toLowerCase());
  for (const copy of [title, text]) {
    expect(copy).not.toMatch(
      /школ|парк|ремонт|окна|рынок|Циан|Авито|🔑|🏫|🚇/iu,
    );
    expect(descriptionError(copy)).toBeNull();
  }
});

test.each([0, '0'])('studio indicated by zero rooms (%s)', (rooms) => {
  const { title, text } = composeCopy({
    ...facts,
    deal: 'short_rent',
    attributes: { area: 28, rooms },
  });
  expect(title).toBe('Сдаётся посуточно студия 28 м²');
  expect(text).toContain('Сдаётся посуточно студия');
  expect(text).toContain('в сутки');
  expect(text).not.toContain('0-комнат');
});

test.each([
  [
    'house',
    { area: 110, land_area: 600, floors: 2, terrace: true },
    'Дом 110 м² на участке 600 м²',
    'терраса',
  ],
  [
    'townhouse',
    { area: 160, country_bedroom_count: 3 },
    'Таунхаус 160 м²',
    'Спален — 3',
  ],
  [
    'room',
    { area: 70, room_area: 14, rooms_in_apartment: 3 },
    'Комната 14 м²',
    'Комнат в квартире — 3',
  ],
  [
    'land',
    { area: 900, land_status: 'ИЖС', land_access: 'asphalt', floor: 2 },
    'Земельный участок 900 м² под ИЖС',
    'асфальтированная дорога',
  ],
  [
    'commercial',
    {
      area: 200,
      commercial_property_type: 'Офис',
      commercial_has_parking: true,
    },
    'Офис 200 м²',
    'парковка',
  ],
  [
    'parking',
    { area: 20, parking_unit_type: 'garage', heating: true },
    'Гараж 20 м² с отоплением',
    'отопление',
  ],
  [
    'parking',
    { area: 13, parking_unit_type: 'parking_space', security: true },
    'Машино-место 13 м²',
    'охрана',
  ],
] as const)(
  'uses the specific %s property and its own area',
  (category, attributes, heading, detail) => {
    const { title, text } = composeCopy({
      ...facts,
      category,
      attributes: { ...attributes, kitchen_area: 9, balcony: true },
      deal: 'sale',
      address: '',
      price: '',
    });
    expect(title).toBe(
      'Продаётся ' + heading.slice(0, 1).toLowerCase() + heading.slice(1),
    );
    expect(text).toContain(detail);
    expect(text).not.toMatch(/школ|парк рядом|₽|метро|на 2-м этаже/iu);
    if (!['townhouse', 'house', 'room'].includes(category))
      expect(text).not.toMatch(/кухн|балкон/iu);
  },
);

test('reject unsafe source data and avoid unverified claims for partial facts', () => {
  for (const unsafe of [
    'Бля',
    'https://foo.test',
    'Телефон +7 900 123-45-67',
    'Голосуйте за кандидата',
  ]) {
    expect(() => composeCopy({ ...facts, address: unsafe })).toThrow();
    expect(() =>
      composeCopy({ ...facts, attributes: { metro: unsafe } }),
    ).toThrow();
  }
  const sparse = composeCopy({
    ...facts,
    deal: 'sale',
    attributes: { area: '44,5' },
    address: 'Казань',
    price: '',
  });
  expect(sparse.text).toContain('Продаётся квартира площадью 44,5 м²');
  expect(sparse.text).not.toMatch(/этаж|метро|парк|₽|комнат/iu);
  expect(() => composeCopy({ ...facts, attributes: {}, address: '' })).toThrow(
    'Укажите адрес',
  );
  expect(() => composeCopy({ ...facts, address: 'Л'.repeat(3100) })).toThrow();
});

test.each(['', 'sale_later', 'rent', 'unknown'])(
  'refuses to infer sale or duration for unknown deal %s',
  (deal) => {
    expect(() => composeCopy({ ...facts, deal })).toThrow(
      'Выберите тип недвижимости и сделку.',
    );
  },
);
