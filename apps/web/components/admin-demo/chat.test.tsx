import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { filterThreads, Inbox, initialFilter } from './chat';
import { Sidebar, StaffMode } from './common';
import { threads } from './fixtures';
import { countUnread, macros } from './inbox';
import type { Desk, Snapshot } from './model';

afterEach(cleanup);

function inbox(filter = initialFilter, target = '1058', staff = false) {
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
    <StaffMode.Provider value={staff}>
      <Sidebar desk={desk} />
      <Inbox {...desk} rows={rows} filter={filter} onFilter={vi.fn()} />
    </StaffMode.Provider>,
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

test('staff search still finds tickets by internal identifiers and real numbers in customer messages', () => {
  const row = {
    ...threads[0]!,
    id: '36a1ee7a-dc65-4eab-9c46-9df5dcad824b',
    listingId: '7912f003-c725-4f4e-9af7-9632e2636712',
  };
  for (const query of [row.id, row.listingId, '7912F003', '42816']) {
    expect(filterThreads([row], { ...initialFilter, query })).toEqual([row]);
  }
});

test('staff sees a one-response warning and sends the reply only once', async () => {
  const run = inbox(initialFilter, '1058', true);
  expect(screen.queryByText(/№\s*1058/)).toBeNull();
  const field = screen.getByRole('textbox', { name: 'Ответ пользователю' });
  const send = screen.getByRole('button', { name: 'Ответить и закрыть' });
  const note = screen.getByText(/Можно отправить только один ответ/);
  expect(field.getAttribute('aria-describedby')).toBe(note.id);
  expect(send.getAttribute('aria-describedby')).toBe(note.id);
  fireEvent.click(screen.getByRole('button', { name: 'Вставить ответ' }));
  fireEvent.click(send);
  await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  expect(run.mock.calls[0]?.[0]).toMatchObject({
    op: 'reply',
    id: '1058',
    text: expect.stringContaining('№42816'),
  });
});

test('closed staff tickets hide templates and unavailable actions', () => {
  inbox(initialFilter, '1051', true);
  expect(screen.getByText('Обращение закрыто')).toBeTruthy();
  expect(screen.queryByText('Шаблоны')).toBeNull();
  expect(screen.queryByText('Быстрые ответы')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Вернуть в работу' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Ответить и закрыть' }),
  ).toBeNull();
});
