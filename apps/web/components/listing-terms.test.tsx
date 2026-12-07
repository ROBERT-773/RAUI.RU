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

test.each([
  ['sale', 'commercial'],
  ['long_rent', 'parking'],
  ['short_rent', 'house'],
])('the author can opt in to online showings for %s / %s', (deal, category) => {
  const onChange = vi.fn();
  const existing = { contactMode: 'messages' };
  const fields = (terms: ListingTerms, canEditOnlineShowing = true) => (
    <ListingTermsFields
      deal={deal}
      category={category}
      terms={terms}
      canEditOnlineShowing={canEditOnlineShowing}
      onChange={onChange}
    />
  );
  const { rerender } = render(fields(existing));
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Готов показать онлайн',
  });
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  expect(onChange).toHaveBeenLastCalledWith({
    ...existing,
    onlineShowing: true,
  });

  rerender(fields({ ...existing, onlineShowing: true }));
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  expect(onChange).toHaveBeenLastCalledWith({
    ...existing,
    onlineShowing: false,
  });

  rerender(fields({ ...existing, onlineShowing: true }, false));
  expect(
    screen.queryByRole('checkbox', { name: 'Готов показать онлайн' }),
  ).toBeNull();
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
  expect(select.selectedOptions[0]?.text).toBe('Не указан');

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
  expect(select.selectedOptions[0]?.text).toBe('Не указан');
  rerender(fields(existingTerms, 'long_rent'));
  expect(screen.queryByRole('combobox', { name: 'Тип продажи' })).toBeNull();
});
