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
      container.querySelectorAll('input,legend'),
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
    const input = screen.getByLabelText<HTMLInputElement>(label);
    expect(input.type).toBe('time');
    expect(input.step).toBe('60');
    expect(input.value).toBe('');
    expect(input.required).toBe(false);
  }
});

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
  ['checkInTime', 'Время заезда', '15:45'],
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
    const input = screen.getByLabelText<HTMLInputElement>(label);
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
    '4100',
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
  expect(screen.getByLabelText('Залог, ₽')).toHaveProperty('value', '17100');
  fireEvent.click(screen.getByRole('button', { name: '½ месяца' }));
  expect(change).toHaveBeenLastCalledWith({ ...terms, deposit: 46000 });
  fireEvent.click(screen.getByRole('button', { name: 'Без залога' }));
  expect(change).toHaveBeenLastCalledWith({ ...terms, deposit: 0 });
  fireEvent.click(screen.getByRole('button', { name: '50%' }));
  expect(change).toHaveBeenLastCalledWith({
    commissionMode: 'percent',
    commission: 50,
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

test('long rentals distinguish missing, included and separately paid utilities', () => {
  const change = vi.fn();
  const fields = (terms: ListingTerms) => (
    <ListingTermsFields deal="long_rent" terms={terms} onChange={change} />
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
