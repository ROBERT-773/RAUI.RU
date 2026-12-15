import { expect, test } from 'vitest';
import { rentalFacts, rentalMoveInAmount } from './rental-facts';

test('apartment vacancy is a calendar date, distinct from short-stay availability', () => {
  const date = { vacantFrom: '2028-02-29' };
  expect(rentalFacts(date, 'long_rent', 'apartment')).toEqual([
    {
      label: 'Дата освобождения',
      value: '29.02.2028',
    },
  ]);
  expect(
    rentalFacts({ vacantFrom: '2027-02-29' }, 'long_rent', 'apartment'),
  ).toEqual([]);
  expect(
    rentalFacts({ availableFrom: '2028-02-29' }, 'long_rent', 'apartment'),
  ).toEqual([]);
  expect(rentalFacts(date, 'short_rent', 'apartment')).toEqual([]);
  expect(rentalFacts(date, 'sale', 'apartment')).toEqual([]);
  expect(rentalFacts(date, 'long_rent', 'room')).toEqual([]);
});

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

test('apartment rental uses only exact months and tenant payments for move-in amounts', () => {
  const terms = {
    commission: 50,
    commissionPayer: 'tenant',
    deposit: 10_000,
    rentalPartnerBonusPercent: 75,
  } as const;
  expect(
    rentalMoveInAmount('50000', { ...terms, prepayment: '3 месяца' }),
  ).toBe(185_000);
  expect(
    rentalMoveInAmount('50000', { ...terms, prepayment: '4 месяца и более' }),
  ).toBeNull();
  for (const [utilities, expected] of [
    [{ utilitiesIncluded: false }, 'Оплачиваются отдельно'],
    [{ utilitiesIncluded: true }, 'Включены в стоимость'],
    [{ utilitiesByMeter: true }, 'Арендатор оплачивает только по счётчикам'],
    [
      { utilitiesIncluded: false, utilitiesFullBill: true },
      'Арендатор оплачивает всю квитанцию',
    ],
  ] as const) {
    expect(
      rentalFacts(
        { ...utilities, rentalPartnerBonusPercent: 75 },
        'long_rent',
        'apartment',
      ),
    ).toEqual([{ label: 'Коммунальные платежи', value: expected }]);
  }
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

test('only the tenant commission is part of the tenant move-in amount', () => {
  const prepaid = { prepayment: '1 месяц', deposit: 30_000 } as const;
  for (const fee of [{ commission: 50 }, { commissionFixed: 25_000 }]) {
    const owner = { ...prepaid, ...fee, commissionPayer: 'owner' } as const;
    const tenant = { ...prepaid, ...fee, commissionPayer: 'tenant' } as const;
    expect(rentalMoveInAmount('50000', owner)).toBe(80_000);
    expect(rentalMoveInAmount('50000', tenant)).toBe(105_000);
    expect(rentalFacts(owner, 'long_rent', 'house')).toContainEqual({
      label: 'Комиссия',
      value: expect.stringMatching(/^Платит собственник · (50 %|25\s000 ₽)$/),
    });
    expect(rentalFacts(tenant, 'long_rent', 'apartment')).toContainEqual({
      label: 'Комиссия',
      value: expect.stringMatching(/^Платит арендатор · (50 %|25\s000 ₽)$/),
    });
  }
});

test('short lets omit monthly charges and preserve an explicit deposit', () => {
  expect(
    rentalFacts(
      {
        deposit: 500,
        utilitiesIncluded: true,
        utilitiesByMeter: true,
        commissionPayer: 'tenant',
        commission: 50,
        prepayment: '1 месяц',
        longRentDuration: 'year_or_longer',
      },
      'short_rent',
      'apartment',
    ),
  ).toEqual([{ label: 'Залог', value: '500 ₽' }]);
});

test('legacy metering wins over old utility flags and commercial rent does not expose a housing payer', () => {
  expect(
    rentalFacts(
      { utilitiesByMeter: true, utilitiesIncluded: false },
      'long_rent',
      'room',
    ),
  ).toEqual([
    { label: 'Коммунальные платежи', value: 'Отдельно по счётчикам' },
  ]);
  expect(
    rentalFacts(
      { commission: 30, commissionPayer: 'owner' },
      'long_rent',
      'commercial',
    ),
  ).toEqual([{ label: 'Комиссия', value: '30 %' }]);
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
