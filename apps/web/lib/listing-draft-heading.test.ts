import { expect, test } from 'vitest';
import { listingDraftHeading } from './listing-draft-heading';

test.each([
  'Квартира после обрыва pjwonddt-ffbm-kbbi-bekc-ccfhippdbyjn',
  'Квартира после обрыва igffpglb-jofn-kjaj-bifg-fhhhmmmilbmo',
  'Запись 54b31f75-9999-44f7-86ae-5491992ba17c',
  '',
])('uses the property instead of a technical draft title %s', (title) => {
  expect(
    listingDraftHeading(title, 'secondary', 'Москва, Тверская улица, 19', '2'),
  ).toBe('2-комнатная квартира · Москва, Тверская улица, 19');
});

test('preserves entered text and handles missing facts, zero and unrelated rooms', () => {
  expect(
    listingDraftHeading('Квартира у парка', 'apartment', 'Москва', 2),
  ).toBe('Квартира у парка');
  expect(listingDraftHeading('', 'apartment', undefined, 0)).toBe('Студия');
  expect(listingDraftHeading('', 'house', undefined, 3)).toBe('Дом');
  expect(
    listingDraftHeading('', 'parking', undefined, undefined, 'garage'),
  ).toBe('Гараж');
  expect(
    listingDraftHeading('', 'parking', undefined, undefined, 'parking_space'),
  ).toBe('Машино-место');
  expect(listingDraftHeading('', 'parking', undefined, undefined, 'box')).toBe(
    'Бокс',
  );
  expect(listingDraftHeading('', 'parking', undefined, undefined)).toBe(
    'Гараж или машино-место',
  );
  expect(listingDraftHeading('', undefined, undefined, undefined)).toBe(
    'Черновик объявления',
  );
});
