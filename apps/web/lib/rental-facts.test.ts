import { expect, test } from 'vitest';
import { rentalFacts, rentalMoveInAmount } from './rental-facts';

test('short stays publish the supplied local times only on compatible offers', () => {
  const times = { checkInTime: '23:59', checkOutTime: '00:00' };
  expect(
    rentalFacts(
      {
        minimumNights: 2,
        guestCapacity: 3,
        ...times,
        childrenPolicy: 'Да',
      },
      'short_rent',
      'apartment',
    ),
  ).toEqual([
    { label: 'Минимум ночей', value: 2 },
    { label: 'Максимум гостей', value: 3 },
    { label: 'Время заезда', value: '23:59' },
    { label: 'Время выезда', value: '00:00' },
    { label: 'Можно с детьми', value: 'Да' },
  ]);
  expect(rentalFacts({ checkOutTime: '11:25' }, 'short_rent', 'house')).toEqual(
    [{ label: 'Время выезда', value: '11:25' }],
  );
  expect(
    rentalFacts(
      { checkInTime: '24:00', checkOutTime: '10:60' },
      'short_rent',
      'room',
    ),
  ).toEqual([]);
  expect(rentalFacts(times, 'sale', 'apartment')).toEqual([]);
  expect(rentalFacts(times, 'long_rent', 'apartment')).toEqual([]);
  expect(rentalFacts(times, 'short_rent', 'commercial')).toEqual([]);
});

test('public commercial rental facts label only an explicit lease type', () => {
  expect(
    rentalFacts({ commercialLeaseType: 'sublease' }, 'long_rent', 'commercial'),
  ).toEqual([{ label: 'Вид аренды', value: 'Субаренда' }]);
  expect(rentalFacts({}, 'long_rent', 'commercial')).toEqual([]);
  expect(
    rentalFacts(
      { commercialLeaseType: 'sublease' },
      'short_rent',
      'commercial',
    ),
  ).toEqual([]);
});

test('commercial rent publishes explicit VAT and expenses only for matching terms', () => {
  const terms = {
    commercialVat: 'exempt',
    commercialRatePerMetre: 2345.67,
    commercialExpenses: 'separate',
    commercialExpenseAmount: 7120,
  };
  const facts = rentalFacts(terms, 'long_rent', 'commercial');
  expect(facts).toContainEqual({ label: 'НДС', value: 'Без НДС' });
  expect(facts).toContainEqual({
    label: 'Ставка',
    value: expect.stringMatching(/2\s345,67 ₽\/м² в месяц/),
  });
  expect(facts).toContainEqual({
    label: 'Эксплуатационные расходы',
    value: expect.stringMatching(/7\s120 ₽ в месяц отдельно/),
  });
  expect(
    rentalFacts(
      { ...terms, commercialExpenses: 'included' },
      'long_rent',
      'commercial',
    ),
  ).toContainEqual({
    label: 'Эксплуатационные расходы',
    value: 'Включены в ставку',
  });
  expect(rentalFacts(terms, 'long_rent', 'apartment')).toEqual([]);
  expect(rentalFacts(terms, 'sale', 'commercial')).toEqual([]);
});

test('only an explicitly specified house part is shown in long rent terms', () => {
  expect(rentalFacts({ houseOffer: 'part' }, 'long_rent', 'house')).toEqual([
    { label: 'Что сдаётся', value: 'Часть дома' },
  ]);
  expect(rentalFacts({}, 'long_rent', 'house')).toEqual([]);
  expect(rentalFacts({ houseOffer: 'part' }, 'short_rent', 'house')).toEqual(
    [],
  );
});

test('displays a stated long rental duration separately from prepayment', () => {
  const terms = {
    prepayment: '1 месяц',
    longRentDuration: 'several_months',
  };
  expect(rentalFacts(terms, 'long_rent', 'room')).toEqual([
    { label: 'Срок аренды', value: 'На несколько месяцев' },
    { label: 'Предоплата', value: '1 месяц' },
  ]);
  expect(rentalFacts(terms, 'long_rent', 'parking')).toEqual([
    { label: 'Срок аренды', value: 'На несколько месяцев' },
    { label: 'Предоплата', value: '1 месяц' },
  ]);
  expect(rentalFacts(terms, 'short_rent', 'room')).toEqual([]);
  expect(rentalFacts({}, 'long_rent', 'room')).toEqual([]);
});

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
