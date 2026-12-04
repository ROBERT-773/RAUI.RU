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
