import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListingOfferFields from './listing-offer-fields';

afterEach(cleanup);

test('Sapphire uses the live sale price and total area for its unit price', () => {
  const view = (price: string, area: unknown, deal = 'sale') => (
    <ListingOfferFields
      sapphire
      section="price"
      category="apartment"
      deal={deal}
      attributes={{ area, living_area: 20 }}
      price={price}
      title=""
      description=""
      terms={{}}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />
  );
  const { rerender } = render(view('9700000', '48.5'));
  expect(screen.getByText('200 000 ₽/м²')).toBeTruthy();
  rerender(view('4850000', 48.5));
  expect(screen.getByText('100 000 ₽/м²')).toBeTruthy();
  rerender(view('4850000', 0));
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
  rerender(view('50000', 48.5, 'long_rent'));
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
});

test('short rental fields show daily pricing and delegate changes and reset', () => {
  const onPriceChange = vi.fn();
  const onReset = vi.fn();
  render(
    <ListingOfferFields
      deal="short_rent"
      title="Квартира"
      price="5000"
      description="  Текст  "
      terms={{}}
      dirty
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={onPriceChange}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
      onReset={onReset}
    />,
  );
  fireEvent.change(screen.getByLabelText('Цена, ₽ за сутки'), {
    target: { value: '5500' },
  });
  expect(onPriceChange).toHaveBeenCalledWith('5500');
  expect(screen.getByText(/Символов в описании: 5/)).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Описание' })).toHaveProperty(
    'maxLength',
    3000,
  );
  expect(screen.getByText(/9 \/ 3 000/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Отменить несохранённые изменения' }),
  );
  expect(onReset).toHaveBeenCalledOnce();
});

test('a new title field waits for interaction before showing a required error', () => {
  render(
    <ListingOfferFields
      deal="sale"
      title=""
      price=""
      description=""
      terms={{}}
      section="description"
      issues={{ title: 'Введите название' }}
      dirty={false}
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={vi.fn()}
    />,
  );
  const field = screen.getByLabelText('Название');
  expect(field.hasAttribute('aria-invalid')).toBe(false);
  expect(screen.queryByText('Введите название')).toBeNull();
  fireEvent.blur(field);
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Введите название').id).toBe(
    field.getAttribute('aria-describedby'),
  );
});
