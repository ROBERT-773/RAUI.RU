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

const menuName = 'Действия: Управление публикацией';

function openMenu() {
  const states = within(
    screen.getByRole('group', { name: 'Управление публикацией' }),
  );
  const trigger = states.getByRole('button', {
    name: menuName,
    expanded: false,
  });
  fireEvent.click(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  return within(states.getByRole('dialog', { name: menuName }));
}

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
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Приостановить' })).toBeNull();
  const published = openMenu();
  expect(
    published
      .getByRole('link', { name: 'Открыть опубликованное объявление' })
      .getAttribute('href'),
  ).toBe('/listings/example');
  fireEvent.click(published.getByRole('button', { name: 'Приостановить' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onPause).toHaveBeenCalledOnce();
  expect(onArchive).not.toHaveBeenCalled();
  expect(onStartEdit).not.toHaveBeenCalled();
  fireEvent.click(
    openMenu().getByRole('button', { name: 'Обновить дату публикации' }),
  );
  expect(onRenew).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();

  rerender(actions('paused', true));
  expect(screen.queryByRole('button', { name: 'Редактировать' })).toBeNull();
  const paused = openMenu();
  expect(
    paused.queryByRole('button', { name: 'Обновить дату публикации' }),
  ).toBeNull();
  expect(paused.queryByRole('link')).toBeNull();
  expect(paused.queryByRole('button', { name: 'Приостановить' })).toBeNull();
  const archive = paused.getByRole<HTMLButtonElement>('button', {
    name: 'Перенести в архив',
  });
  expect(archive.disabled).toBe(true);
  fireEvent.click(archive);
  expect(onArchive).not.toHaveBeenCalled();
  fireEvent.click(paused.getByRole('button', { name: 'Закрыть меню' }));

  rerender(actions('paused'));
  fireEvent.click(
    openMenu().getByRole('button', { name: 'Перенести в архив' }),
  );
  expect(onArchive).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();

  rerender(actions('archived'));
  expect(screen.queryByRole('button')).toBeNull();
});

test('opening the published editor does not invoke the separate pause action', () => {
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
  const start = edit.getByRole('button', {
    name: 'Редактировать',
  });
  const trigger = edit.getByRole('button', { name: menuName, expanded: false });
  expect(edit.getAllByRole('button')).toEqual([start, trigger]);
  const menu = openMenu();
  const renew = menu.getByRole('button', {
    name: 'Обновить дату публикации',
  });
  expect(start.compareDocumentPosition(renew)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  fireEvent.click(menu.getByRole('button', { name: 'Закрыть меню' }));
  expect(document.activeElement).toBe(trigger);
  expect(onStartEdit).not.toHaveBeenCalled();
  fireEvent.click(start);
  expect(onStartEdit).toHaveBeenCalledOnce();
  expect(onPause).not.toHaveBeenCalled();
});
