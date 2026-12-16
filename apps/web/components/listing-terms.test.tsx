import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import ListingTermsFields, { type ListingTerms } from './listing-terms';

afterEach(cleanup);

test('apartment rental keeps broker bonus, tenant fees and prepayment independent', () => {
  const onChange = vi.fn();
  const view = (
    terms: ListingTerms,
    sellerRole = 'agent',
    deal = 'long_rent',
  ) => (
    <ListingTermsFields
      category="apartment"
      deal={deal}
      sellerRole={sellerRole}
      terms={terms}
      onChange={onChange}
    />
  );
  const { rerender } = render(view({}));
  fireEvent.click(screen.getByText('Комиссия и бонус'));
  expect(screen.queryByText('Платит собственник')).toBeNull();
  expect(
    screen.getByRole('group', { name: 'Комиссия с арендатора' }),
  ).toBeTruthy();
  const bonus = screen.getByLabelText<HTMLInputElement>('Бонус посреднику, %');
  expect(bonus.value).toBe('');
  fireEvent.change(bonus, { target: { value: '12,5' } });
  const terms = { rentalPartnerBonusPercent: 12.5 };
  expect(onChange).toHaveBeenLastCalledWith(terms);
  rerender(view(terms));
  fireEvent.click(screen.getByRole('button', { name: 'Без комиссии' }));
  expect(onChange).toHaveBeenLastCalledWith({
    ...terms,
    commissionMode: 'none',
    commission: 0,
  });
  rerender(
    view({ ...terms, commission: 50, commissionPayer: 'tenant' }, 'agency'),
  );
  fireEvent.change(bonus, { target: { value: '0' } });
  expect(onChange).toHaveBeenLastCalledWith({
    rentalPartnerBonusPercent: 0,
    commission: 50,
    commissionPayer: 'tenant',
  });
  fireEvent.change(bonus, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({
    commission: 50,
    commissionPayer: 'tenant',
  });
  for (const [role, deal] of [
    ['owner', 'long_rent'],
    ['agent', 'short_rent'],
    ['agent', 'sale'],
  ]) {
    rerender(view(terms, role, deal));
    expect(screen.queryByLabelText('Бонус посреднику, %')).toBeNull();
  }
});

test('apartment rent preserves a previous explicit owner payment and the old prepayment interval', () => {
  const onChange = vi.fn();
  const previous = {
    commission: 25,
    commissionPayer: 'owner',
    prepayment: '3 месяца и более',
  };
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields
      category="apartment"
      deal="long_rent"
      terms={terms}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields(previous));
  fireEvent.click(screen.getByText('Комиссия', { selector: 'summary span' }));
  fireEvent.click(screen.getByText('Залог и предоплата'));
  expect(
    screen.getByRole('button', { name: 'Платит собственник', pressed: true }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: '3 месяца и более', pressed: true }),
  ).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  for (const value of ['1 месяц', '2 месяца', '3 месяца', '4 месяца и более']) {
    fireEvent.click(screen.getByRole('button', { name: value }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...previous,
      prepayment: value,
    });
  }
  rerender(fields({ ...previous, prepayment: '4 месяца и более' }));
  expect(screen.queryByText('3 месяца и более')).toBeNull();
  expect(
    screen.getByRole('button', { name: '4 месяца и более', pressed: true })
      .textContent,
  ).toBe('4+');
});

test('apartment rent distinguishes full invoice from an unspecified separate payment', () => {
  const onChange = vi.fn();
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields
      category="apartment"
      deal="long_rent"
      terms={terms}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields({}));
  const button = (name: string) => screen.getByRole('button', { name });
  const bills = within(
    screen.getByRole('group', { name: 'Коммунальные платежи' }),
  );
  expect(bills.getAllByRole('button')).toHaveLength(3);
  expect(bills.queryByRole('button', { pressed: true })).toBeNull();
  rerender(fields({ utilitiesIncluded: false }));
  expect(bills.getByRole('button', { pressed: true }).textContent).toBe(
    'Отдельно · без уточнения',
  );
  fireEvent.click(button('Арендатор оплачивает всю квитанцию'));
  const full = { utilitiesIncluded: false, utilitiesFullBill: true };
  expect(onChange).toHaveBeenLastCalledWith(full);
  rerender(fields(full));
  expect(bills.getByRole('button', { pressed: true })).toBe(
    button('Арендатор оплачивает всю квитанцию'),
  );
  fireEvent.click(button('Арендатор платит по счётчикам'));
  expect(onChange).toHaveBeenLastCalledWith({ utilitiesByMeter: true });
  rerender(fields({ utilitiesByMeter: true }));
  expect(bills.getByRole('button', { pressed: true })).toBe(
    button('Арендатор платит по счётчикам'),
  );
  fireEvent.click(button('Включены в стоимость'));
  expect(onChange).toHaveBeenLastCalledWith({ utilitiesIncluded: true });
});

test('unit price uses the room area only and stays absent without it', () => {
  const props = {
    category: 'room',
    deal: 'sale',
    price: 3_300_000,
    area: 72,
    terms: {},
    onChange: vi.fn(),
  };
  const { rerender } = render(<ListingTermsFields {...props} />);
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
  rerender(<ListingTermsFields {...props} roomArea="16,5" />);
  expect(screen.getByText(/200\s000 ₽\/м²/)).toBeTruthy();
  rerender(<ListingTermsFields {...props} roomArea="16.5" deal="long_rent" />);
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
});

test.each(['commercial', 'parking', 'land'])(
  'non-residential %s sales do not ask for a flat sale type or residents',
  (category) => {
    render(
      <ListingTermsFields
        category={category}
        deal="sale"
        terms={{ saleType: 'direct', registeredResidents: '0' }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('Тип продажи')).toBeNull();
    expect(
      screen.queryByRole('group', { name: 'Зарегистрировано жильцов' }),
    ).toBeNull();
    expect(screen.getByLabelText('Возможен торг')).toBeTruthy();
    expect(
      Boolean(screen.queryByLabelText('Есть несовершеннолетние собственники')),
    ).toBe(category === 'land');
  },
);

test('short stay fields start with nights, guests and empty local times before policies, deposit and dates', () => {
  const { container } = render(
    <ListingTermsFields
      deal="short_rent"
      category="room"
      onChange={vi.fn()}
      terms={{}}
      sapphire
    />,
  );
  expect(
    Array.from(
      container.querySelectorAll('input,select,legend'),
      (node) => node.getAttribute('name') ?? node.textContent,
    ),
  ).toEqual([
    'minimumNights',
    'guestCapacity',
    'checkInTime',
    'checkOutTime',
    'Можно с детьми',
    'Можно с животными',
    'Можно курить',
    'deposit',
    'availableFrom',
    'availableUntil',
  ]);
  for (const label of ['Время заезда', 'Время выезда']) {
    const input = screen.getByRole<HTMLSelectElement>('combobox', {
      name: label,
    });
    expect(input.options).toHaveLength(49);
    expect(input.options[1]?.value).toBe('00:00');
    expect(input.options[2]?.value).toBe('00:30');
    expect(input.options[48]?.value).toBe('23:30');
    expect(input.value).toBe('');
    expect(input.required).toBe(false);
  }
});

test.each([
  ['minimumNights', 'ночей', 365],
  ['guestCapacity', 'гостей', 9999],
] as const)(
  'steps %s within the permitted range without changing other terms',
  (key, noun, maximum) => {
    const onChange = vi.fn();
    const fields = (terms: ListingTerms) => (
      <ListingTermsFields
        deal="short_rent"
        category="house"
        terms={terms}
        onChange={onChange}
      />
    );
    const existing = { checkInTime: '15:45' };
    const { rerender } = render(fields(existing));
    const control = (action: string) =>
      screen.getByRole<HTMLButtonElement>('button', {
        name: action + ' количество ' + noun,
      });
    const plus = control('Увеличить');
    const minus = control('Уменьшить');
    expect(minus.disabled).toBe(true);
    fireEvent.click(plus);
    expect(onChange).toHaveBeenLastCalledWith({ ...existing, [key]: 1 });
    rerender(fields({ ...existing, [key]: 1 }));
    expect(minus.disabled).toBe(true);
    fireEvent.click(plus);
    expect(onChange).toHaveBeenLastCalledWith({ ...existing, [key]: 2 });
    rerender(fields({ ...existing, [key]: maximum }));
    expect(plus.disabled).toBe(true);
    fireEvent.click(minus);
    expect(onChange).toHaveBeenLastCalledWith({
      ...existing,
      [key]: maximum - 1,
    });
  },
);

test.each([
  ['minimumNights', 'Минимум ночей', 365],
  ['guestCapacity', 'Максимум гостей', 9999],
] as const)(
  'masks %s as a positive integer without silently changing pasted data',
  (name, label, max) => {
    const onChange = vi.fn();
    const props = { deal: 'short_rent', category: 'room', onChange };
    const terms = { checkInTime: '15:30' };
    const view = render(<ListingTermsFields {...props} terms={terms} />);
    const input = screen.getByRole<HTMLInputElement>('textbox', {
      name: label,
    });
    expect(input.inputMode).toBe('numeric');
    expect(input.getAttribute('aria-required')).toBe('true');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByRole('spinbutton', { name: label })).toBeNull();
    fireEvent.blur(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('status').id).toBe(
      input.getAttribute('aria-describedby'),
    );
    fireEvent.change(input, { target: { value: '1' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...terms, [name]: 1 });
    const updated = { ...terms, [name]: 1 };
    view.rerender(<ListingTermsFields {...props} terms={updated} />);
    expect(screen.queryByRole('status')).toBeNull();
    onChange.mockClear();
    for (const raw of [
      '0',
      '01',
      '1e2',
      '1E2',
      '+2',
      '-2',
      '1.5',
      '1,5',
      '1 2',
      ' 2',
      String(max + 1),
    ]) {
      fireEvent.change(input, { target: { value: raw } });
      expect(input.value).toBe('1');
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByRole('status').textContent).toContain(
        'от 1 до ' + max,
      );
    }
    fireEvent.change(input, { target: { value: String(max) } });
    expect(onChange).toHaveBeenLastCalledWith({ ...terms, [name]: max });
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(terms);
  },
);

test.each([
  ['checkInTime', 'Время заезда', '15:30'],
  ['checkOutTime', 'Время выезда', '00:00'],
] as const)(
  'sets and clears %s independently while retaining availability',
  (key, label, value) => {
    const onChange = vi.fn();
    const terms = {
      availableFrom: '2028-04-04',
      availableUntil: '2028-04-06',
      [key === 'checkInTime' ? 'checkOutTime' : 'checkInTime']: '10:15',
    };
    const props = { deal: 'short_rent', category: 'apartment', onChange };
    const view = render(<ListingTermsFields {...props} terms={terms} />);
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const updated = { ...terms, [key]: value };
    expect(onChange).toHaveBeenLastCalledWith(updated);
    view.rerender(<ListingTermsFields {...props} terms={updated} />);
    const input = screen.getByLabelText<HTMLSelectElement>(label);
    expect(input.value).toBe(value);
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(terms);
    for (const deal of ['sale', 'long_rent']) {
      view.rerender(
        <ListingTermsFields {...props} deal={deal} terms={updated} />,
      );
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  },
);

test('preserves a previously saved minute outside the half-hour grid until the owner changes it', () => {
  const onChange = vi.fn();
  const terms = { checkInTime: '14:45', checkOutTime: '11:05' };
  render(
    <ListingTermsFields
      deal="short_rent"
      category="house"
      terms={terms}
      onChange={onChange}
    />,
  );
  const arrival = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Время заезда',
  });
  expect(arrival.value).toBe('14:45');
  expect(arrival.options).toHaveLength(50);
  expect(screen.getByLabelText('Время выезда')).toHaveProperty(
    'value',
    '11:05',
  );
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(arrival, { target: { value: '15:00' } });
  expect(onChange).toHaveBeenLastCalledWith({ ...terms, checkInTime: '15:00' });
});

test('the first permitted check-out respects the minimum stay across a month boundary', () => {
  const fields = (minimumNights: number) => (
    <ListingTermsFields
      deal="short_rent"
      category="room"
      onChange={vi.fn()}
      terms={{
        availableFrom: '2028-02-28',
        availableUntil: '2028-03-01',
        minimumNights,
        guestCapacity: 2,
      }}
    />
  );
  const { rerender } = render(fields(3));
  const until = screen.getByLabelText<HTMLInputElement>(
    'Доступно до (дата выезда)',
  );
  expect(until.min).toBe('2028-03-02');
  expect(until.checkValidity()).toBe(false);
  expect(screen.getByText(/короче минимального срока/)).toBeTruthy();
  rerender(fields(2));
  expect(until.min).toBe('2028-03-01');
  expect(until.checkValidity()).toBe(true);
  expect(screen.queryByText(/короче минимального срока/)).toBeNull();
});

test('commercial monthly rate updates total rent, follows current area and clears hidden expenses', () => {
  const onChange = vi.fn();
  const onPriceChange = vi.fn();
  const terms = {
    commercialLeaseType: 'direct',
    commercialExpenses: 'separate',
    commercialExpenseAmount: 4100,
  };
  const props = {
    category: 'commercial',
    deal: 'long_rent',
    terms,
    price: 180000,
    area: 120,
    onChange,
    onPriceChange,
  };
  const { rerender } = render(<ListingTermsFields {...props} />);
  const input = screen.getByLabelText<HTMLInputElement>('Ставка, ₽/м² в месяц');
  expect(input.value).toBe('1 500');
  fireEvent.change(input, { target: { value: '1250,25' } });
  expect(onPriceChange).toHaveBeenLastCalledWith('150030');
  rerender(<ListingTermsFields {...props} price={150030} area={60} />);
  expect(input.value).toBe('2 500,5');
  fireEvent.change(screen.getByLabelText('НДС'), {
    target: { value: 'exempt' },
  });
  expect(onChange).toHaveBeenLastCalledWith({
    ...terms,
    commercialVat: 'exempt',
  });
  expect(screen.getByLabelText('Сумма расходов, ₽ в месяц')).toHaveProperty(
    'value',
    '4 100',
  );
  fireEvent.change(screen.getByLabelText('Эксплуатационные расходы'), {
    target: { value: 'included' },
  });
  const included = {
    commercialLeaseType: 'direct',
    commercialExpenses: 'included',
  };
  expect(onChange).toHaveBeenLastCalledWith(included);
  rerender(<ListingTermsFields {...props} terms={included} area={0} />);
  expect(screen.queryByLabelText('Сумма расходов, ₽ в месяц')).toBeNull();
  expect(input.disabled).toBe(true);
  rerender(<ListingTermsFields {...props} category="apartment" />);
  expect(screen.queryByLabelText('НДС')).toBeNull();
  expect(screen.queryByLabelText('Ставка, ₽/м² в месяц')).toBeNull();
});

test('Sapphire owner stepper preserves 3+ and clears an optional count', () => {
  const change = vi.fn();
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields sapphire deal="sale" terms={terms} onChange={change} />
  );
  const { rerender } = render(fields({ ownerCount: '2', negotiable: true }));
  const plus = screen.getByRole<HTMLButtonElement>('button', {
    name: /Увеличить количество собственников/,
  });
  fireEvent.click(plus);
  expect(change).toHaveBeenLastCalledWith({
    ownerCount: '3+',
    negotiable: true,
  });
  rerender(fields({ ownerCount: '3+' }));
  expect(plus.disabled).toBe(true);
  expect(screen.getByLabelText('Количество собственников').textContent).toBe(
    '3+',
  );
  rerender(fields({ ownerCount: '1', negotiable: true }));
  fireEvent.click(
    screen.getByRole('button', { name: /Уменьшить количество собственников/ }),
  );
  expect(change).toHaveBeenLastCalledWith({ negotiable: true });
});

test('Sapphire rental shortcuts keep a custom deposit and separate guest policies', () => {
  const change = vi.fn();
  const terms = {
    deposit: 17100,
    commissionMode: 'fixed',
    commissionFixed: 7000,
    petsPolicy: 'Нет',
    childrenPolicy: 'Да',
  };
  const { rerender } = render(
    <ListingTermsFields
      sapphire
      deal="long_rent"
      category="apartment"
      price={92000}
      terms={terms}
      onChange={change}
    />,
  );
  for (const label of ['Правила проживания', 'Залог и предоплата', 'Комиссия'])
    fireEvent.click(screen.getByText(label, { selector: 'summary span' }));
  expect(screen.getByLabelText('Залог, ₽')).toHaveProperty('value', '17 100');
  fireEvent.click(screen.getByRole('button', { name: '50% месяца' }));
  expect(change).toHaveBeenLastCalledWith({ ...terms, deposit: 46000 });
  fireEvent.click(screen.getByRole('button', { name: 'Без залога' }));
  expect(change).toHaveBeenLastCalledWith({ ...terms, deposit: 0 });
  expect(screen.getByLabelText('Комиссия, ₽')).toHaveProperty('value', '7 000');
  fireEvent.click(screen.getByRole('button', { name: 'Платит арендатор' }));
  expect(change).toHaveBeenLastCalledWith({
    ...terms,
    commissionPayer: 'tenant',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Указать в процентах' }));
  expect(change).toHaveBeenLastCalledWith({
    commissionMode: 'percent',
    deposit: 17100,
    petsPolicy: 'Нет',
    childrenPolicy: 'Да',
  });
  const pets = within(screen.getByRole('group', { name: 'Можно с животными' }));
  fireEvent.click(pets.getByRole('button', { name: 'Да' }));
  expect(change).toHaveBeenLastCalledWith({ ...terms, petsPolicy: 'Да' });
  rerender(
    <ListingTermsFields
      sapphire
      deal="short_rent"
      category="apartment"
      price={5100}
      terms={{}}
      onChange={change}
    />,
  );
  expect(screen.queryByRole('button', { name: '50%' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Комиссия' })).toBeNull();
  expect(screen.queryByLabelText('Срок аренды')).toBeNull();
  expect(
    screen.queryByRole('group', { name: 'Коммунальные платежи' }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '50% от суток' }));
  expect(change).toHaveBeenLastCalledWith({ deposit: 2550 });
  fireEvent.click(screen.getByRole('button', { name: 'За сутки' }));
  expect(change).toHaveBeenLastCalledWith({ deposit: 5100 });
});

test('commercial lease type can be left blank in a draft but is required for publication', () => {
  const change = vi.fn();
  const terms = { prepayment: '1 месяц' };
  const fields = (deal: string, category: string, terms: ListingTerms) => (
    <ListingTermsFields
      deal={deal}
      category={category}
      terms={terms}
      onChange={change}
    />
  );
  const { rerender } = render(fields('long_rent', 'commercial', terms));
  const lease = screen.getByLabelText('Вид аренды');
  expect(lease.getAttribute('aria-required')).toBe('true');
  expect(lease).toHaveProperty('value', '');
  fireEvent.change(lease, { target: { value: 'sublease' } });
  const applied = { ...terms, commercialLeaseType: 'sublease' };
  expect(change).toHaveBeenLastCalledWith(applied);
  rerender(fields('long_rent', 'commercial', applied));
  expect(lease).toHaveProperty('value', 'sublease');
  fireEvent.change(lease, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith(terms);
  rerender(fields('sale', 'commercial', applied));
  expect(screen.queryByLabelText('Вид аренды')).toBeNull();
  rerender(fields('long_rent', 'parking', applied));
  expect(screen.queryByLabelText('Вид аренды')).toBeNull();
});

test('long rental house offers distinguish a whole house, a part and an unspecified offer', () => {
  const change = vi.fn();
  const unchanged = { longRentDuration: 'year_or_longer' };
  const fields = (deal: string, category: string, terms: ListingTerms) => (
    <ListingTermsFields
      deal={deal}
      category={category}
      terms={terms}
      onChange={change}
    />
  );
  const { rerender } = render(fields('long_rent', 'house', unchanged));
  const offer = screen.getByLabelText('Что сдаётся');
  expect(offer).toHaveProperty('value', '');
  fireEvent.change(offer, { target: { value: 'part' } });
  expect(change).toHaveBeenLastCalledWith({ ...unchanged, houseOffer: 'part' });
  rerender(fields('long_rent', 'house', { ...unchanged, houseOffer: 'part' }));
  expect(offer).toHaveProperty('value', 'part');
  fireEvent.change(offer, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith(unchanged);
  rerender(fields('short_rent', 'house', unchanged));
  expect(screen.queryByLabelText('Что сдаётся')).toBeNull();
  rerender(fields('long_rent', 'townhouse', unchanged));
  expect(screen.queryByLabelText('Что сдаётся')).toBeNull();
});

test('sets and clears an optional long rental duration without changing prepayment', () => {
  const change = vi.fn();
  const terms = { prepayment: '1 месяц' };
  const fields = (deal: string, category: string, terms: ListingTerms) => (
    <ListingTermsFields
      deal={deal}
      category={category}
      terms={terms}
      onChange={change}
    />
  );
  const { rerender } = render(fields('long_rent', 'apartment', terms));
  const duration = screen.getByLabelText('Срок аренды');
  expect(duration).toHaveProperty('value', '');
  fireEvent.change(duration, { target: { value: 'year_or_longer' } });
  const updated = { ...terms, longRentDuration: 'year_or_longer' };
  expect(change).toHaveBeenLastCalledWith(updated);

  rerender(fields('long_rent', 'apartment', updated));
  expect(duration).toHaveProperty('value', 'year_or_longer');
  fireEvent.change(duration, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith(terms);
  for (const category of ['parking', 'commercial', 'land']) {
    rerender(fields('long_rent', category, updated));
    expect(screen.getByLabelText('Срок аренды')).toHaveProperty(
      'value',
      'year_or_longer',
    );
  }
  rerender(fields('short_rent', 'apartment', updated));
  expect(screen.queryByLabelText('Срок аренды')).toBeNull();
});

test('guest rules start blank and each explicit decision can be cleared', () => {
  const change = vi.fn();
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields
      deal="short_rent"
      category="house"
      terms={terms}
      onChange={change}
    />
  );

  const { rerender } = render(fields({}));
  expect(
    screen.getAllByRole('button', { name: 'Нет', pressed: false }),
  ).toHaveLength(3);
  expect(
    screen.getAllByRole('button', { name: 'Да', pressed: false }),
  ).toHaveLength(3);
  const smoking = within(screen.getByRole('group', { name: 'Можно курить' }));
  fireEvent.click(smoking.getByRole('button', { name: 'Нет' }));
  expect(change).toHaveBeenLastCalledWith({ smokingPolicy: 'Нет' });
  const terms = { childrenPolicy: 'Да', smokingPolicy: 'Нет' };
  rerender(fields(terms));
  expect(
    smoking.getByRole('button', { name: 'Нет' }).getAttribute('aria-pressed'),
  ).toBe('true');
  fireEvent.click(smoking.getByRole('button', { name: 'Нет' }));
  expect(change).toHaveBeenLastCalledWith({ childrenPolicy: 'Да' });
  fireEvent.click(smoking.getByRole('button', { name: 'Да' }));
  expect(change).toHaveBeenCalledWith({ ...terms, smokingPolicy: 'Да' });
});

test('long housing rent asks who pays and recalculates the fee as the price changes', () => {
  const onChange = vi.fn();
  const fields = (terms: ListingTerms, price = 92000) => (
    <ListingTermsFields
      sapphire
      category="room"
      deal="long_rent"
      price={price}
      terms={terms}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields({}));
  const commission = within(screen.getByRole('group', { name: 'Комиссия' }));
  expect(commission.getAllByRole('button', { pressed: false })).toHaveLength(3);
  expect(screen.queryByLabelText('Комиссия, %')).toBeNull();
  fireEvent.click(commission.getByRole('button', { name: 'Платит арендатор' }));
  const selected = { commissionMode: 'percent', commissionPayer: 'tenant' };
  expect(onChange).toHaveBeenLastCalledWith(selected);
  rerender(fields(selected));
  const input = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Комиссия, %',
  });
  expect(input.inputMode).toBe('numeric');
  for (const commission of [30, 50, 100]) {
    fireEvent.click(screen.getByRole('button', { name: commission + '%' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...selected, commission });
  }
  fireEvent.change(input, { target: { value: '12,5' } });
  const custom = { ...selected, commission: 12.5 };
  expect(onChange).toHaveBeenLastCalledWith(custom);
  rerender(fields(custom));
  expect(screen.getByText(/11\s500\s₽/)).toBeTruthy();
  rerender(fields(custom, 160000));
  expect(screen.getByText(/20\s000\s₽/)).toBeTruthy();
  fireEvent.click(
    commission.getByRole('button', { name: 'Платит собственник' }),
  );
  expect(onChange).toHaveBeenLastCalledWith({
    ...custom,
    commissionPayer: 'owner',
  });
  fireEvent.change(input, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith(selected);
  fireEvent.click(commission.getByRole('button', { name: 'Без комиссии' }));
  expect(onChange).toHaveBeenLastCalledWith({
    commissionMode: 'none',
    commission: 0,
  });
  rerender(fields({ commissionMode: 'none', commission: 0 }));
  expect(screen.queryByLabelText('Комиссия, %')).toBeNull();
  fireEvent.click(commission.getByRole('button', { name: 'Платит арендатор' }));
  expect(onChange).toHaveBeenLastCalledWith(selected);
});

test('deposit presets wait for a valid price and preserve the original numeric entry', () => {
  const onChange = vi.fn();
  const props = {
    category: 'apartment',
    deal: 'long_rent',
    terms: { deposit: 0 },
    onChange,
  };
  const { rerender } = render(<ListingTermsFields {...props} />);
  const group = within(screen.getByRole('group', { name: 'Размер залога' }));
  expect(group.getAllByRole('button')).toHaveLength(3);
  expect(group.getByRole('button', { name: 'За месяц' })).toHaveProperty(
    'disabled',
    true,
  );
  expect(group.getByRole('button', { name: '50% месяца' })).toHaveProperty(
    'disabled',
    true,
  );
  const field = screen.getByLabelText<HTMLInputElement>('Залог, ₽');
  expect(field.inputMode).toBe('numeric');
  expect(field.checkValidity()).toBe(true);
  fireEvent.click(
    group.getByRole('button', { name: 'Без залога', pressed: true }),
  );
  expect(onChange).toHaveBeenLastCalledWith({});
  fireEvent.change(field, { target: { value: '12 500,5' } });
  expect(onChange).toHaveBeenLastCalledWith({ deposit: 12500.5 });
  rerender(
    <ListingTermsFields
      {...props}
      price={10001}
      terms={{ deposit: 12500.5 }}
    />,
  );
  expect(field.value).toBe('12 500,5');
  fireEvent.click(group.getByRole('button', { name: '50% месяца' }));
  expect(onChange).toHaveBeenLastCalledWith({ deposit: 5000.5 });
  fireEvent.click(group.getByRole('button', { name: 'За месяц' }));
  expect(onChange).toHaveBeenLastCalledWith({ deposit: 10001 });
});

test('housing utilities start blank and preserve the separate by-meter mode', () => {
  const onChange = vi.fn();
  const fields = (terms: ListingTerms, issues = {}) => (
    <ListingTermsFields
      deal="long_rent"
      category="house"
      terms={terms}
      issues={issues}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields({}));
  const controls = within(
    screen.getByRole('group', { name: 'Коммунальные платежи' }),
  );
  const included = controls.getByRole('button', {
    name: 'Включены в стоимость',
  });
  const separate = controls.getByRole('button', {
    name: 'Оплачиваются отдельно',
  });
  expect(controls.getAllByRole('button', { pressed: false })).toHaveLength(2);
  expect(included.hasAttribute('aria-invalid')).toBe(false);
  rerender(fields({}, { utilitiesIncluded: 'Укажите условия' }));
  expect(included.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Укажите условия').id).toBe(
    included.getAttribute('aria-describedby'),
  );
  fireEvent.click(separate);
  expect(onChange).toHaveBeenLastCalledWith({ utilitiesIncluded: false });
  rerender(fields({ utilitiesIncluded: false }));
  fireEvent.click(controls.getByLabelText('По счётчикам'));
  expect(onChange).toHaveBeenLastCalledWith({ utilitiesByMeter: true });
  rerender(fields({ utilitiesByMeter: true }));
  expect(controls.getByLabelText('По счётчикам')).toHaveProperty(
    'checked',
    true,
  );
  expect(separate.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(included);
  expect(onChange).toHaveBeenLastCalledWith({ utilitiesIncluded: true });
  rerender(fields({ utilitiesIncluded: true }));
  expect(controls.queryByLabelText('По счётчикам')).toBeNull();
});

test('a commercial rental keeps the utility selector and supports clearing its value', () => {
  const change = vi.fn();
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields
      deal="long_rent"
      category="commercial"
      terms={terms}
      onChange={change}
    />
  );
  const { rerender } = render(fields({ deposit: 0 }));
  const select = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Коммунальные платежи',
  });
  expect(select.selectedOptions[0]?.text).toBe('Не указано');

  fireEvent.change(select, { target: { value: 'false' } });
  expect(change).toHaveBeenLastCalledWith({
    deposit: 0,
    utilitiesIncluded: false,
  });
  rerender(fields({ deposit: 0, utilitiesIncluded: false }));
  expect(select.selectedOptions[0]?.text).toBe('Оплачиваются отдельно');

  fireEvent.change(select, { target: { value: 'true' } });
  expect(change).toHaveBeenLastCalledWith({
    deposit: 0,
    utilitiesIncluded: true,
  });
  rerender(fields({ deposit: 0, utilitiesIncluded: true }));
  expect(select.selectedOptions[0]?.text).toBe('Включены');

  fireEvent.change(select, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith({ deposit: 0 });
});

test('продавец может явно указать часть дома при продаже', () => {
  const change = vi.fn();
  render(
    <ListingTermsFields
      category="house"
      deal="sale"
      terms={{ negotiable: true }}
      onChange={change}
    />,
  );
  fireEvent.change(screen.getByLabelText('Что продаётся'), {
    target: { value: 'part' },
  });
  expect(change).toHaveBeenCalledWith({ negotiable: true, houseOffer: 'part' });
});

test.each([undefined, false, true])(
  'продажа не спрашивает о несовершеннолетних жильцах и сохраняет старое значение (%s)',
  (minorResidents) => {
    const change = vi.fn();
    const terms = minorResidents === undefined ? {} : { minorResidents };
    render(
      <ListingTermsFields
        category="apartment"
        deal="sale"
        terms={terms}
        onChange={change}
      />,
    );
    expect(
      screen.queryByLabelText('Есть несовершеннолетние жильцы'),
    ).toBeNull();
    expect(
      screen.getByLabelText('Есть несовершеннолетние собственники'),
    ).toBeTruthy();
    fireEvent.click(
      within(
        screen.getByRole('group', { name: 'Зарегистрировано жильцов' }),
      ).getByRole('button', { name: '1' }),
    );
    expect(change).toHaveBeenCalledWith({ ...terms, registeredResidents: '1' });
  },
);

test('new build sales allow a blank classification without losing an earlier selection', () => {
  const onChange = vi.fn();
  const fields = (category: string, terms: ListingTerms) => (
    <ListingTermsFields
      deal="sale"
      category={category}
      terms={terms}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields('new_build', {}));
  const select = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Тип продажи',
  });
  expect(select.getAttribute('aria-required')).toBe('false');
  expect(select.hasAttribute('data-awaiting-choice')).toBe(false);
  expect(select.selectedOptions[0]?.text).toBe('Не указано');
  rerender(fields('new_build', { saleType: 'alternative' }));
  expect(select.value).toBe('alternative');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({});
  rerender(fields('secondary', {}));
  const required = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Тип продажи',
  });
  expect(required.getAttribute('aria-required')).toBe('true');
  expect(required.getAttribute('data-awaiting-choice')).toBe('true');
  expect(required.selectedOptions[0]?.text).toBe('Выберите тип продажи');
  expect(required.closest('[data-required-card]')).toBeTruthy();
});

test('выбор типа продажи сохраняет остальные условия и оставляет старые объявления без догадок', () => {
  const change = vi.fn();
  const existingTerms = { negotiable: true, ownershipPeriod: 'Более 5 лет' };
  const fields = (terms: ListingTerms, deal = 'sale') => (
    <ListingTermsFields deal={deal} terms={terms} onChange={change} />
  );
  const { rerender } = render(fields(existingTerms));
  const select = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Тип продажи',
  });
  expect(select.selectedOptions[0]?.text).toBe('Выберите тип продажи');

  fireEvent.change(select, { target: { value: 'direct' } });
  expect(change).toHaveBeenLastCalledWith({
    ...existingTerms,
    saleType: 'direct',
  });
  rerender(fields({ ...existingTerms, saleType: 'direct' }));
  expect(select.selectedOptions[0]?.text).toBe('Прямая продажа');

  fireEvent.change(select, { target: { value: 'alternative' } });
  expect(change).toHaveBeenLastCalledWith({
    ...existingTerms,
    saleType: 'alternative',
  });
  rerender(fields({ ...existingTerms, saleType: 'alternative' }));
  expect(select.selectedOptions[0]?.text).toBe('Альтернативная продажа');

  fireEvent.change(select, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith(existingTerms);
  rerender(fields({ ...existingTerms, saleType: 'legacy' }));
  expect(select.selectedOptions[0]?.text).toBe('Выберите тип продажи');
  rerender(fields(existingTerms, 'long_rent'));
  expect(screen.queryByRole('combobox', { name: 'Тип продажи' })).toBeNull();
});
