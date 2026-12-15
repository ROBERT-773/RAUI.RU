import { expect, test } from 'vitest';
import { cabinetDate, formatMinorRubles } from './cabinet-format';

test.each([
  ['0', '0 ₽'],
  [3500000, '35 000 ₽'],
  ['-50000', '−500 ₽'],
  ['-5', '−0,05 ₽'],
  ['270', '2,70 ₽'],
  ['900719925474099307', '9 007 199 254 740 993,07 ₽'],
  ['unknown', 'Сумма недоступна'],
  [1.01, 'Сумма недоступна'],
] as const)(
  'shows exact minor-unit amount %s without zero kopecks',
  (value, expected) => {
    expect(formatMinorRubles(value).replace(/\s/g, ' ')).toBe(expected);
  },
);

test('calendar dates retain their day and registration times use Moscow time', () => {
  expect(cabinetDate('2028-02-29')).toBe('29.02.2028');
  expect(cabinetDate('2027-02-29')).toBe('Дата недоступна');
  expect(cabinetDate('invalid')).toBe('Дата недоступна');
  expect(cabinetDate('2027-12-31T21:15:00Z')).toBe('01.01.2028, 00:15 МСК');
});
