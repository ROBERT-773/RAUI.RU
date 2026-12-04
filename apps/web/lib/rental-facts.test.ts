import { expect, test } from 'vitest';
import { rentalFacts } from './rental-facts';

test.each([{ commission: 0 }, { commissionFixed: 0 }])(
  'labels a confirmed zero rental commission as no commission ($#)',
  (terms) => {
    expect(rentalFacts(terms, 'long_rent')).toContainEqual({
      label: 'Комиссия',
      value: 'Без комиссии',
    });
  },
);

test('omits commission if unknown or not part of the deal', () => {
  expect(rentalFacts({}, 'long_rent')).toEqual([]);
  expect(rentalFacts({ commission: 0 }, 'short_rent')).toEqual([]);
  expect(rentalFacts({ commission: 0 }, 'sale')).toEqual([]);
});

test('retains the amount and unit of a positive commission', () => {
  expect(rentalFacts({ commission: 50 }, 'long_rent')).toContainEqual({
    label: 'Комиссия',
    value: '50 %',
  });
  expect(rentalFacts({ commissionFixed: 750 }, 'long_rent')).toContainEqual({
    label: 'Комиссия',
    value: '750 ₽',
  });
});
