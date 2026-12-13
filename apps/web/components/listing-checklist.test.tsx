import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ListingChecklist from './listing-checklist';

afterEach(cleanup);

const address = { key: 'address', label: 'Расположение' };
const details = { key: 'details', label: 'Параметры квартиры' };

test('describes the state as complete only after every required section is filled', () => {
  const onSelect = vi.fn();
  const { rerender } = render(
    <ListingChecklist
      sections={[address, { ...details, hint: 'Укажите площадь' }]}
      current="details"
      disabled={false}
      onSelect={onSelect}
    />,
  );

  expect(
    screen.getByRole('button', { name: 'Что осталось заполнить 1/2' }),
  ).toBeTruthy();

  rerender(
    <ListingChecklist
      sections={[address, details]}
      current="details"
      disabled={false}
      onSelect={onSelect}
    />,
  );

  const button = screen.getByRole('button', {
    name: 'Все обязательные поля заполнены 2/2',
  });
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(
    screen.getByRole('button', { name: /^Расположение\s*Готово$/ }),
  );
  expect(onSelect).toHaveBeenCalledWith('address');
});

test('keeps the dedicated heading in the editor even when no sections are missing', () => {
  render(
    <ListingChecklist
      sections={[address]}
      current="address"
      disabled={false}
      heading="Разделы редактирования"
      onSelect={vi.fn()}
    />,
  );

  expect(
    screen.getByRole('button', { name: 'Разделы редактирования 1/1' }),
  ).toBeTruthy();
});
