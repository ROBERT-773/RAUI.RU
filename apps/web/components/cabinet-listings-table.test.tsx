import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import CabinetListingsTable from './cabinet-listings-table';

afterEach(cleanup);

test.each([true, false])(
  'cabinet table shows missing facts and exact amounts (inventory %s)',
  (inventory) => {
    render(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        rows={[
          { id: 'one', object: 'Черновик', status: 'draft', price: null },
          {
            id: 'two',
            object: 'Квартира',
            status: 'published',
            dealType: 'long_rent',
            price: '35000.00',
            area: '40.5',
            floor: '0',
          },
          {
            id: 'three',
            object: 'Студия',
            status: 'published',
            dealType: 'sale',
            price: '35000.05',
          },
        ]}
      />,
    );
    const table = screen.getByRole('table');
    expect(table.textContent).not.toContain('—');
    expect(table.textContent).toContain('Цена не указана');
    expect(table.textContent).toContain('40,5 м²');
    expect(table.textContent).toMatch(/35\s000\s₽ \/ мес\./);
    expect(table.textContent).toMatch(/35\s000,05\s₽/);
    expect(table.textContent).not.toContain(',00');
  },
);

test('only loads the cover until interaction, keeps the listing closed and handles a single remaining photo', async () => {
  const user = userEvent.setup();
  const openCover = vi.fn();
  const row = {
    id: 'one',
    name: 'Парк',
    status: 'published',
    object: 'Парк',
    cover: 'a',
    openCover,
  };
  function grid(photoIds: string[]) {
    return (
      <CabinetListingsTable
        label="Список"
        layout="grid"
        rows={[{ ...row, photoIds }]}
      />
    );
  }
  const { rerender } = render(grid(['a', 'b', 'c', 'd']));
  const gallery = screen.getByRole('group', { name: 'Фотографии: Парк' });
  expect(gallery.querySelectorAll('img')).toHaveLength(1);
  expect(within(gallery).getByText('1/4')).toBeTruthy();
  await user.hover(gallery);
  expect(gallery.querySelectorAll('img')).toHaveLength(3);
  expect(openCover).not.toHaveBeenCalled();
  rerender(grid(['a']));
  expect(screen.queryByRole('button', { name: 'Следующее фото' })).toBeNull();
  expect(screen.getByText('1/1')).toBeTruthy();
  await user.click(
    screen.getByRole('button', { name: 'Открыть карточку объявления' }),
  );
  expect(openCover).toHaveBeenCalledOnce();
});

test.each([
  { layout: 'grid', inventory: true },
  { layout: 'table', inventory: true },
  { layout: 'table', inventory: false },
] as const)(
  'opens statistics independently of the cover in $layout (inventory: $inventory)',
  async ({ layout, inventory }) => {
    const user = userEvent.setup();
    const openActivity = vi.fn();
    const openCover = vi.fn();
    const row = {
      id: 'one',
      name: 'У парка',
      object: 'У парка',
      status: 'published',
      cover: 'photo-1',
      openCover,
      openActivity,
      cardActivity: {
        views: 116,
        callClicks: 0,
        inquiries: null,
        favoriteAdditions: 5,
      },
    };
    const { rerender } = render(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        layout={layout}
        rows={[row]}
      />,
    );
    const metrics = screen.getByLabelText('Статистика объявления');
    expect(
      Array.from(
        metrics.querySelectorAll('dd'),
        (element) => element.textContent,
      ),
    ).toEqual(['116', '0', '5']);
    const action = screen.getByRole('button', {
      name: 'Открыть статистику: У парка',
    });
    expect(action.getAttribute('aria-haspopup')).toBe('dialog');
    action.focus();
    await user.keyboard('{Enter}');
    expect(openActivity).toHaveBeenCalledOnce();
    expect(openCover).not.toHaveBeenCalled();
    rerender(
      <CabinetListingsTable
        label="Объявления"
        inventory={inventory}
        layout={layout}
        rows={[{ ...row, status: 'draft' }]}
      />,
    );
    expect(
      screen.queryByRole('button', { name: /Открыть статистику/ }),
    ).toBeNull();
    expect(screen.queryByLabelText('Статистика объявления')).toBeNull();
  },
);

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
  expect(passive.querySelector('img')?.src).toBe(
    new URL('/api/v1/media/photo-1/small', document.baseURI).href,
  );
  expect(within(passive).queryByRole('button')).toBeNull();
  expect(within(missing).queryByRole('button')).toBeNull();
  expect(within(missing).queryByRole('checkbox')).toBeNull();
  expect(missing.dataset.selected).toBeUndefined();
});
