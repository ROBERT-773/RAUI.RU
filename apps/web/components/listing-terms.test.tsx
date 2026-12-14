import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import ListingTermsFields, {
  defaultRentalGuestPolicies,
  type ListingTerms,
} from './listing-terms';

afterEach(cleanup);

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

test('commercial lease type is optional, editable and separate from rental terms', () => {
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
  rerender(fields('long_rent', 'parking', updated));
  expect(screen.queryByLabelText('Срок аренды')).toBeNull();
  rerender(fields('short_rent', 'apartment', updated));
  expect(screen.queryByLabelText('Срок аренды')).toBeNull();
});

test('residential rentals start with three separate guest rules set to No', () => {
  const terms = defaultRentalGuestPolicies('short_rent', 'house');
  expect(terms).toEqual({
    childrenPolicy: 'Нет',
    petsPolicy: 'Нет',
    smokingPolicy: 'Нет',
  });
  expect(defaultRentalGuestPolicies('sale', 'house')).toEqual({});
  expect(defaultRentalGuestPolicies('long_rent', 'parking')).toEqual({});
  const change = vi.fn();
  render(
    <ListingTermsFields
      deal="short_rent"
      category="house"
      terms={terms}
      onChange={change}
    />,
  );

  const smoking = within(screen.getByRole('group', { name: 'Можно курить' }));
  expect(
    smoking.getByRole('button', { name: 'Нет' }).getAttribute('aria-pressed'),
  ).toBe('true');
  fireEvent.click(smoking.getByRole('button', { name: 'Нет' }));
  expect(change).not.toHaveBeenCalled();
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
