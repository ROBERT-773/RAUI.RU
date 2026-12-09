import { expect, test } from 'vitest';
import { rentalFacts, rentalMoveInAmount } from './rental-facts';

test('calculates the move-in amount from explicit rent, deposit and commission', () => {
  expect(
    rentalMoveInAmount('50000.00', {
      prepayment: '1 месяц',
      deposit: 30_000,
      commission: 50,
    }),
  ).toBe(105_000);
  expect(
    rentalMoveInAmount('50000', {
      prepayment: '2 месяца',
      deposit: 0,
      commissionFixed: 5_000,
      utilitiesByMeter: true,
    }),
  ).toBe(105_000);
});

test('omits a move-in amount if one of its components is unknown', () => {
  expect(
    rentalMoveInAmount('50000', { prepayment: '1 месяц', deposit: 10_000 }),
  ).toBeNull();
  expect(
    rentalMoveInAmount('50000', {
      prepayment: '3 месяца и более',
      deposit: 0,
      commission: 0,
    }),
  ).toBeNull();
});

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
