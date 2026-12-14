import { expect, test } from 'vitest';
import { composeCopy, type DescriptionFacts } from './listing-description';
import { compareListings } from './listing-comparison';
import { descriptionError } from '@raui/config/listing-text';

const facts: DescriptionFacts = {
  title: 'Квартира на Лобачевского',
  deal: 'long_rent',
  category: 'secondary',
  price: '92000',
  address: 'Москва, ул. Лобачевского, 8',
  attributes: {
    area: 48,
    rooms: 2,
    floor: 11,
    floors: 17,
    kitchen_area: 12,
    metro: 'Проспект Вернадского',
    metro_walk_minutes: 9,
  },
  features: ['С мебелью', 'заменены окна', 'рядом парк'],
};

test('four formats use verified data and offer three distinct compliant titles', () => {
  const texts = new Set<string>();
  for (const key of ['raui', 'cian', 'avito', 'social'] as const) {
    const { text, titles, analysis } = composeCopy(facts, key);
    texts.add(text);
    expect(text).toContain('92 000 ₽ в месяц');
    expect(text).toContain('48 м²');
    expect(text).toContain('11');
    expect(text).toContain('17');
    expect(text).toContain('9 мин пешком');
    expect(text).toContain('заменены окна');
    expect(analysis).toContain('3 аналога');
    expect(text.length).toBeLessThanOrEqual(key === 'avito' ? 650 : 3000);
    if (key === 'cian') expect(text).not.toMatch(/🔑|🏫|🚇/u);
    if (key === 'social') expect(text).toContain('🏫');
    expect(new Set(titles).size).toBe(3);
    for (const value of [text, ...titles])
      expect(descriptionError(value)).toBeNull();
  }
  expect(texts.size).toBe(4);
});
test('comparison ranks rare features only within the sample, never invents features or nearby places', () => {
  const data = compareListings(facts, ['С мебелью', 'Заменены окна']);
  expect(data.ranked[0]).toBe('Заменены окна');
  expect(data.places).toContain('школы');
  for (const address of [
    'Москва, ул. Лобачевского, 80',
    'Москва, ул. Лобачевского, 8 к. 2',
    'Тверь, ул. Лобачевского, 8',
  ]) {
    const copy = composeCopy({ ...facts, address, features: [] }, 'raui');
    expect(copy.text).not.toMatch(/школ|парк|окна|мебель/iu);
  }
  for (const attributes of [
    { area: 220, rooms: 2 },
    { area: 48, rooms: 4 },
  ]) {
    expect(
      compareListings({ ...facts, attributes }, ['Парк']).analysis,
    ).toContain('нет объектов');
  }
});
test('reject unsafe source data before formatting and avoid unverified claims for partial facts', () => {
  for (const unsafe of [
    'Бля',
    'https://foo.test',
    'Телефон +7 900 123-45-67',
    'Голосуйте за кандидата',
  ]) {
    expect(() =>
      composeCopy({ ...facts, features: [unsafe] }, 'social'),
    ).toThrow();
    expect(() => composeCopy({ ...facts, address: unsafe }, 'avito')).toThrow();
    expect(() =>
      composeCopy({ ...facts, attributes: { metro: unsafe } }, 'raui'),
    ).toThrow();
  }
  const sparse = composeCopy(
    {
      ...facts,
      deal: 'sale',
      attributes: { area: '44,5' },
      address: 'Казань',
      price: '',
      features: [],
    },
    'cian',
  );
  expect(sparse.text).toContain('Продаётся квартира площадью 44,5 м²');
  expect(sparse.text).not.toMatch(/этаж|метро|парк|₽|комнат/iu);
  expect(new Set(sparse.titles).size).toBe(3);
  expect(() =>
    composeCopy({ ...facts, attributes: {}, address: '' }, 'raui'),
  ).toThrow('Укажите адрес');
});
test('platform limits keep the price intact and reject an overlong lead rather than truncating it', () => {
  const extra = Array.from({ length: 190 }, (_, n) => 'Особенность номер ' + n);
  for (const platform of ['avito', 'cian', 'social'] as const) {
    const result = composeCopy({ ...facts, features: extra }, platform);
    expect(result.text).toContain('92 000 ₽');
    expect(result.text.length).toBeLessThanOrEqual(
      { avito: 650, cian: 3000, social: 950 }[platform],
    );
  }
  expect(() =>
    composeCopy({ ...facts, address: 'Л'.repeat(3100) }, 'cian'),
  ).toThrow();
});
