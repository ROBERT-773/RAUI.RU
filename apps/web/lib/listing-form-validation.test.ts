import { expect, test } from 'vitest';
import { privateAddressField } from './listing-form-validation';

test.each([
  'д. 8, кв. 9876',
  'д.8,кв9',
  'д.8кв.17',
  'кв-17',
  'квартира — 17',
  'комн. - 8',
  'КВАРТИРА №123',
  'кв.\u00a0№\u202f１２',
  'квартира номер 17А',
  'кв-ра: 15',
  'комн. № 7',
  'комната #21',
  'КОМ. 2',
])('a private unit marker is detected in each address field: %s', (value) => {
  expect(privateAddressField(value, '', '')).toBe('address');
  expect(privateAddressField('', value, '')).toBe('locality');
  expect(privateAddressField('', '', value)).toBe('district');
});

test.each([
  'Москва, Тверская улица, д. 8/2, корп. 3, стр. 1',
  '4-й квартал, дом 7',
  'квартал 15, кв-л 16',
  'ул. Комсомольская, 7',
  'ул. Квартирная, 5',
  'ул. Садовая, дом № 22',
  'д. 7, 45 кв. м',
  'скв. 9',
  'квартира без номера',
  'комната',
])('building details are not private unit numbers: %s', (value) => {
  expect(privateAddressField(value, value, value)).toBeUndefined();
});
