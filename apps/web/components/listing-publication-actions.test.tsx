import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import ListingPublicationActions from './listing-publication-actions';

afterEach(cleanup);

test('shows publication actions by status and blocks archive with unsaved changes', () => {
  const onPause = vi.fn();
  const onStartEdit = vi.fn();
  const onArchive = vi.fn();
  const onRenew = vi.fn();
  const actions = (status: string, hasUnsavedChanges = false) => (
    <ListingPublicationActions
      listingId="example"
      status={status}
      disabled={false}
      hasUnsavedChanges={hasUnsavedChanges}
      onPause={onPause}
      onStartEdit={onStartEdit}
      onArchive={onArchive}
      onRenew={onRenew}
    />
  );
  const { rerender } = render(actions('published'));
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    '/listings/example',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Приостановить' }));
  expect(onPause).toHaveBeenCalledOnce();
  expect(onStartEdit).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Обновить дату публикации' }),
  );
  expect(onRenew).toHaveBeenCalledOnce();

  rerender(actions('paused', true));
  expect(
    screen.queryByRole('button', { name: 'Обновить дату публикации' }),
  ).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Приостановить' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'В архив' }));
  expect(onArchive).not.toHaveBeenCalled();

  rerender(actions('paused'));
  fireEvent.click(screen.getByRole('button', { name: 'В архив' }));
  expect(onArchive).toHaveBeenCalledOnce();

  rerender(actions('archived'));
  expect(screen.queryByRole('button')).toBeNull();
});

test('opens the requested edit confirmation before publication actions and starts only the confirmed edit', () => {
  const onStartEdit = vi.fn();
  const onPause = vi.fn();
  render(
    <ListingPublicationActions
      initialEdit
      listingId="example"
      status="published"
      disabled={false}
      hasUnsavedChanges={false}
      onPause={onPause}
      onStartEdit={onStartEdit}
      onArchive={vi.fn()}
      onRenew={vi.fn()}
    />,
  );
  const edit = within(
    screen.getByRole('region', { name: 'Редактирование объявления' }),
  );
  expect(edit.getByText(/временно исчезнет из поиска/)).toBeTruthy();
  expect(edit.getByText(/на модерацию/)).toBeTruthy();
  const confirm = edit.getByRole('button', {
    name: 'Приостановить и редактировать',
  });
  const renew = screen.getByRole('button', {
    name: 'Обновить дату публикации',
  });
  expect(confirm.compareDocumentPosition(renew)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(document.activeElement).not.toBe(confirm);
  expect(onStartEdit).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(onStartEdit).toHaveBeenCalledOnce();
  expect(onPause).not.toHaveBeenCalled();
});

test('keeps focus on the edit action when switching between confirmation and cancel', () => {
  const onStartEdit = vi.fn();
  const onPause = vi.fn();
  render(
    <ListingPublicationActions
      listingId="example"
      status="published"
      disabled={false}
      hasUnsavedChanges={false}
      onPause={onPause}
      onStartEdit={onStartEdit}
      onArchive={vi.fn()}
      onRenew={vi.fn()}
    />,
  );
  const edit = within(
    screen.getByRole('region', { name: 'Редактирование объявления' }),
  );
  fireEvent.click(edit.getByRole('button', { name: 'Редактировать' }));
  expect(document.activeElement).toBe(
    edit.getByRole('button', { name: 'Приостановить и редактировать' }),
  );
  fireEvent.click(edit.getByRole('button', { name: 'Отмена' }));
  expect(document.activeElement).toBe(
    edit.getByRole('button', { name: 'Редактировать' }),
  );
  expect(onStartEdit).not.toHaveBeenCalled();
  expect(onPause).not.toHaveBeenCalled();
});
