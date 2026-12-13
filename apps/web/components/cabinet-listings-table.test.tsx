import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import CabinetListingsTable from './cabinet-listings-table';

afterEach(cleanup);

test.each([true, false])(
  'opens the cover with the keyboard and keeps selection separate (inventory: %s)',
  async (inventory) => {
    const user = userEvent.setup();
    const openCover = vi.fn();
    const onSelect = vi.fn();
    const row = {
      id: 'listing-1',
      object: 'Квартира',
      cover: 'photo-1',
      coverLabel: 'Открыть карточку: Квартира',
      selectionLabel: 'Выбрать объявление: Квартира',
      highlighted: true,
      status: 'published',
      openCover,
      onSelect,
    };
    const { rerender } = render(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        rows={[row]}
      />,
    );
    const selection = screen.getByRole<HTMLInputElement>('checkbox', {
      name: row.selectionLabel,
    });
    const photo = screen.getByRole('button', { name: row.coverLabel });
    const listing = photo.closest('tr');
    expect(listing?.dataset.highlighted).toBe('true');
    expect(listing?.dataset.selected).toBeUndefined();
    expect(selection.checked).toBe(false);

    await user.tab();
    expect(document.activeElement).toBe(selection);
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenCalledWith(true);
    expect(openCover).not.toHaveBeenCalled();

    rerender(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        rows={[{ ...row, selected: true }]}
      />,
    );
    expect(selection.checked).toBe(true);
    expect(listing?.dataset.selected).toBe('true');
    await user.tab();
    expect(document.activeElement).toBe(photo);
    await user.keyboard('{Enter}');
    expect(openCover).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();

    rerender(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        rows={[{ ...row, selected: true, selectionDisabled: true }]}
      />,
    );
    expect(selection.disabled).toBe(true);
    expect(selection.checked).toBe(true);
    await user.click(selection);
    expect(onSelect).toHaveBeenCalledOnce();
  },
);

test('preserves a passive cover, and omits controls for rows without the relevant input', () => {
  render(
    <CabinetListingsTable
      label="Объявления"
      inventory
      rows={[
        { id: 'one', object: 'Обложка', cover: 'photo-1', status: 'draft' },
        {
          id: 'two',
          object: 'Без фото',
          openCover: vi.fn(),
          selected: true,
          status: 'draft',
        },
      ]}
    />,
  );
  const passive = screen.getByRole('row', { name: /Обложка/ });
  const missing = screen.getByRole('row', { name: /Без фото/ });
  expect(passive.querySelector('img')?.getAttribute('src')).toBe(
    '/api/v1/media/photo-1/small',
  );
  expect(within(passive).queryByRole('button')).toBeNull();
  expect(within(missing).queryByRole('button')).toBeNull();
  expect(within(missing).queryByRole('checkbox')).toBeNull();
  expect(missing.dataset.selected).toBeUndefined();
});
