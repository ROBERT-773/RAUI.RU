import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ListingInlineEdit } from './listing-inline-edit';

afterEach(cleanup);

function Editor({ multiline = false }: { multiline?: boolean }) {
  const [value, setValue] = useState('');
  return (
    <>
      <ListingInlineEdit
        label="Цена"
        value={value}
        onChange={setValue}
        displayValue={multiline ? undefined : value + ' ₽'}
        placeholder="Введите цену"
        multiline={multiline}
      />
      <output aria-label="Значение поля">{value}</output>
      <button type="button">Дальше</button>
    </>
  );
}

test('reflects edits immediately and commits Enter back to the formatted text button', async () => {
  const user = userEvent.setup();
  render(<Editor />);

  await user.click(screen.getByText('Введите цену'));
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Цена' });
  expect(document.activeElement).toBe(field);
  await user.type(field, '12');
  expect(
    screen.getByRole('status', { name: 'Значение поля' }).textContent,
  ).toBe('12');
  await user.keyboard('{Enter}');

  const trigger = screen.getByRole('button', { name: 'Редактировать Цена' });
  expect(trigger.textContent).toBe('12 ₽');
  expect(document.activeElement).toBe(trigger);
});

test('Escape restores the opened value after local edits', async () => {
  const user = userEvent.setup();
  render(<Editor />);

  await user.click(screen.getByRole('button', { name: 'Редактировать Цена' }));
  await user.type(screen.getByRole('textbox', { name: 'Цена' }), '123');
  await user.keyboard('{Escape}');

  const trigger = screen.getByRole('button', { name: 'Редактировать Цена' });
  expect(trigger.textContent).toBe('Введите цену');
  expect(document.activeElement).toBe(trigger);
});

test('Escape never replaces an intervening external value with the original', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const screenView = render(
    <ListingInlineEdit label="Цена" value="10" onChange={onChange} />,
  );

  await user.click(screen.getByRole('button', { name: 'Редактировать Цена' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Цена' }), {
    target: { value: '12' },
  });
  screenView.rerender(
    <ListingInlineEdit label="Цена" value="12" onChange={onChange} />,
  );
  screenView.rerender(
    <ListingInlineEdit label="Цена" value="15" onChange={onChange} />,
  );
  await user.keyboard('{Escape}');

  expect(
    screen.getByRole('button', { name: 'Редактировать Цена' }).textContent,
  ).toBe('15');
  expect(onChange.mock.calls).toEqual([['12']]);
});

test('multiline Enter inserts a line break and Tab keeps natural focus order', async () => {
  const user = userEvent.setup();
  render(<Editor multiline />);

  await user.click(screen.getByRole('button', { name: 'Редактировать Цена' }));
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Цена',
  });
  await user.type(field, 'Первая{Enter}Вторая');
  expect(field.value).toBe('Первая\nВторая');
  await user.tab();
  expect(screen.queryByRole('textbox', { name: 'Цена' })).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Дальше' }),
  );
});

test('saving locks both closed and open editors', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const screenView = render(
    <ListingInlineEdit label="Цена" value="10" onChange={onChange} disabled />,
  );
  await user.click(screen.getByRole('button', { name: 'Редактировать Цена' }));
  expect(screen.queryByRole('textbox')).toBeNull();

  screenView.rerender(
    <ListingInlineEdit label="Цена" value="10" onChange={onChange} />,
  );
  await user.click(screen.getByRole('button', { name: 'Редактировать Цена' }));
  screenView.rerender(
    <ListingInlineEdit label="Цена" value="10" onChange={onChange} disabled />,
  );
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Цена' });
  expect(field.readOnly).toBe(true);
  await user.type(field, '123');
  expect(onChange).not.toHaveBeenCalled();
});
