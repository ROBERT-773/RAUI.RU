import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ListingChecklist from './listing-checklist';

afterEach(cleanup);

const address = { key: 'address', label: 'Расположение' };
const details = { key: 'details', label: 'Параметры квартиры' };

test('wizard keeps a single progress count and an accessible section picker', () => {
  const onSelect = vi.fn();
  render(
    <ListingChecklist
      compact
      hideCount
      sections={[address, details]}
      current="details"
      disabled={false}
      onSelect={onSelect}
    />,
  );
  const toggle = screen.getByRole('button', { name: 'Разделы' });
  const list = document.getElementById(toggle.getAttribute('aria-controls')!);
  expect(screen.queryByText(/Заполнено .* разделов/)).toBeNull();
  expect(list?.dataset.expanded).toBe('false');
  fireEvent.click(toggle);
  expect(list?.dataset.expanded).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /Расположение/ }));
  expect(onSelect).toHaveBeenCalledWith('address');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

test('compact submission summary explicitly counts sections, separate from steps', () => {
  render(
    <ListingChecklist
      compact
      sections={Array.from({ length: 7 }, (_, index) => ({
        key: String(index),
        label: 'Раздел ' + index,
        hint: index === 6 ? 'Укажите цену' : undefined,
      }))}
      current="6"
      disabled={false}
      onSelect={vi.fn()}
    />,
  );
  const summary = screen.getByRole('button', {
    name: 'Заполнено 6 из 7 разделов',
  });
  fireEvent.click(summary);
  expect(summary.getAttribute('aria-expanded')).toBe('true');
});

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
