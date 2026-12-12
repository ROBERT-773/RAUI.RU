import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ListingSelectionToolbar } from './listing-selection-toolbar';

afterEach(cleanup);

test('selects only the visible rows and allows cancellation', () => {
  const onToggleAll = vi.fn();
  const onCancel = vi.fn();
  const props = {
    visibleCount: 3,
    onToggleAll,
    onCancel,
    onAction: vi.fn(),
  };
  const { rerender } = render(
    <ListingSelectionToolbar
      {...props}
      selectedCount={4}
      visibleSelectedCount={1}
    />,
  );
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Выбрать все показанные',
  });
  expect(checkbox.indeterminate).toBe(true);
  expect(checkbox.checked).toBe(false);
  expect(screen.getByText('Выбрано 4')).toBeTruthy();
  fireEvent.click(checkbox);
  expect(onToggleAll).toHaveBeenLastCalledWith(true);

  rerender(
    <ListingSelectionToolbar
      {...props}
      selectedCount={6}
      visibleSelectedCount={3}
    />,
  );
  expect(checkbox.indeterminate).toBe(false);
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  expect(onToggleAll).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
  expect(onCancel).toHaveBeenCalledOnce();

  rerender(<ListingSelectionToolbar {...props} selectedCount={0} />);
  expect(screen.queryByRole('button')).toBeNull();
});

test('shows why a command is unavailable and leaves the other actions usable', () => {
  const onAction = vi.fn();
  const props = {
    visibleCount: 2,
    selectedCount: 2,
    disabledReasons: { renew: 'Срок можно обновить у активных объявлений.' },
    onToggleAll: vi.fn(),
    onCancel: vi.fn(),
    onAction,
  };
  const { rerender } = render(<ListingSelectionToolbar {...props} />);
  const renew = screen.getByRole('button', {
    name: 'Обновить дату размещения',
  });
  expect(renew.getAttribute('aria-disabled')).toBe('true');
  const reason = screen.getByText(props.disabledReasons.renew);
  expect(renew.getAttribute('aria-describedby')).toBe(reason.id);
  fireEvent.click(renew);
  expect(onAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'В архив' }));
  expect(onAction).toHaveBeenLastCalledWith('archive');
  fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
  expect(onAction).toHaveBeenLastCalledWith('delete');

  onAction.mockClear();
  rerender(<ListingSelectionToolbar {...props} busy />);
  fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
  expect(onAction).not.toHaveBeenCalled();
  expect(screen.getByRole<HTMLInputElement>('checkbox').disabled).toBe(true);
});

test('shows the operation result and per-listing reasons after selection clears', () => {
  render(
    <ListingSelectionToolbar
      visibleCount={0}
      selectedCount={0}
      result={{
        action: 'archive',
        total: 2,
        applied: 1,
        items: [
          { id: 'one', title: 'Квартира на Лесной', outcome: 'applied' },
          {
            id: 'two',
            title: 'Квартира на Южной',
            outcome: 'skipped',
            reason: 'Объявление на модерации.',
          },
        ],
      }}
      onToggleAll={vi.fn()}
      onCancel={vi.fn()}
      onAction={vi.fn()}
    />,
  );
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe(
    'Перенос в архив. Выполнено для 1 из 2',
  );
  const summary = screen.getByText('Результаты по объявлениям');
  const details = summary.closest('details')!;
  expect(details.open).toBe(false);
  fireEvent.click(summary);
  expect(details.open).toBe(true);
  const rows = within(details).getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  const completed = within(rows[0]!);
  expect(completed.getByText('Квартира на Лесной')).toBeTruthy();
  expect(completed.getByText('Готово')).toBeTruthy();
  const skipped = within(rows[1]!);
  expect(skipped.getByText('Квартира на Южной')).toBeTruthy();
  expect(skipped.getByText('Объявление на модерации.')).toBeTruthy();
});
