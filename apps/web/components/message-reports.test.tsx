import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import { MessageReport } from './message-report';
import MessageReportsWorkbench from './message-reports-workbench';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('reports one selected message only after the user picks a reason', async () => {
  vi.mocked(api).mockResolvedValueOnce({ id: 'report' });
  render(<MessageReport thread="thread" message="123" />);

  fireEvent.click(
    screen.getByRole('button', { name: 'Пожаловаться на сообщение' }),
  );
  expect(api).not.toHaveBeenCalled();
  const form = screen.getByRole('form', { name: 'Жалоба на сообщение' });
  fireEvent.change(within(form).getByLabelText('Причина жалобы'), {
    target: { value: 'spam' },
  });
  fireEvent.submit(form);

  expect(await screen.findByText('Жалоба отправлена.')).toBeTruthy();
  expect(api).toHaveBeenCalledExactlyOnceWith(
    'v1/account/threads/thread/messages/123/report',
    'POST',
    { reason: 'spam' },
  );
});

test('the administrator can hide the reported message and the queue refreshes', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({
      items: [
        {
          id: 'report',
          body: 'Тестовое сообщение',
          reason: 'spam',
          created_at: '2026-12-07T00:00:00Z',
        },
      ],
      cursor: null,
    })
    .mockResolvedValueOnce({ state: 'hidden' })
    .mockResolvedValueOnce({ items: [], cursor: null });
  render(<MessageReportsWorkbench />);
  expect(await screen.findByText('Тестовое сообщение')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть сообщение' }));

  expect(await screen.findByText('Сообщение скрыто.')).toBeTruthy();
  expect(
    await screen.findByText('На этой странице нет новых жалоб.'),
  ).toBeTruthy();
  expect(api).toHaveBeenNthCalledWith(
    2,
    'v1/admin/message-reports/report/decision',
    'POST',
    { action: 'hide' },
  );
  expect(screen.queryByText('Тестовое сообщение')).toBeNull();
});
