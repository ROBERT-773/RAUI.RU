import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { filterThreads, Inbox, initialFilter } from './chat';
import { Sidebar } from './common';
import { countUnread, macros, threads } from './inbox';
import type { Desk, Snapshot } from './model';

afterEach(cleanup);

function inbox(filter = initialFilter, target = '1058') {
  const view: Snapshot = {
    me: {
      id: 'qa',
      name: 'Оператор',
      email: 'qa@example.test',
      role: 'moderator',
      rights: ['chat'],
    },
    threads,
    macros,
    complaints: [],
    queue: [],
  };
  const rows = filterThreads(threads, filter);
  const run = vi.fn<Desk['run']>().mockResolvedValue({ view });
  const desk: Desk = {
    tab: 'chat',
    view,
    run,
    open: vi.fn(),
    go: vi.fn(),
    busy: false,
    target,
    unreadChats: countUnread(rows),
  };
  render(
    <>
      <Sidebar desk={desk} />
      <Inbox {...desk} rows={rows} filter={filter} onFilter={vi.fn()} />
    </>,
  );
  return run;
}

test.each([
  ['all', '', 4],
  ['new', '', 4],
  ['all', 'Анна Крылова', 1],
  ['all', 'Ирина', 1],
  ['closed', '', 0],
  ['all', 'нет совпадений', 0],
] as const)('badges match actual unread rows for %s / %s', (mode, query, n) => {
  inbox({ mode, query }, '');
  const dots = screen.queryAllByLabelText('Новое');
  expect(dots).toHaveLength(n);
  const nav = screen.getByRole('button', { name: 'Обращения' });
  expect(nav.querySelector('b')?.textContent ?? '0').toBe(String(n));
  const counter = screen.queryByText(/^\d+ нов/);
  expect(counter?.textContent ?? '').toBe(
    n === 0 ? '' : n === 1 ? '1 новое' : n + ' новых',
  );
});

test('a personalized draft remains editable and Ctrl+Enter sends once, preserving the rules link', async () => {
  const run = inbox();
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Ответ пользователю',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Вставить ответ' }));
  expect(field.value).toContain('№42816');
  expect(field.value).toContain('[Открыть правила]');
  expect(field.value).not.toContain('1058');
  fireEvent.change(field, {
    target: { value: 'Мария, здравствуйте! ' + field.value },
  });
  fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true, repeat: true });
  expect(run).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
  await waitFor(() => expect(field.value).toBe(''));
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]?.[0]).toMatchObject({
    op: 'reply',
    id: '1058',
    text: expect.stringMatching(/^Мария, здравствуйте! .*№42816.*#rules/),
    requestId: expect.any(String),
  });
});

test('the open status and the close command are separate', () => {
  const run = inbox();
  expect(screen.getByRole('status').textContent).toBe('В работе');
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  expect(run.mock.calls[0]?.[0]).toEqual({ op: 'close', id: '1058' });
});

test('a closed chat can be reopened but cannot send replies', () => {
  const run = inbox(initialFilter, '1051');
  expect(screen.getByRole('status').textContent).toBe('Закрыто');
  expect(
    screen.queryByRole('textbox', { name: 'Ответ пользователю' }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в работу' }));
  expect(run.mock.calls[0]?.[0]).toEqual({ op: 'reopen', id: '1051' });
});
