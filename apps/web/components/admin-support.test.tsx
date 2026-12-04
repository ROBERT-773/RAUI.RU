import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import AdminSupport from './admin-support';
vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const ticketId = '22222222-2222-4222-8222-222222222222';
const ticket = {
  id: ticketId,
  topic: 'photos',
  message: 'Вопрос по загрузке фотографий',
  createdAt: '2026-11-29T12:00:00Z',
  repliedAt: null,
  reply: null,
  listingId: null,
};
test('opens a specific answered ticket outside the pending queue and displays its saved reply', async () => {
  vi.mocked(api).mockResolvedValue({
    ...ticket,
    repliedAt: '2026-11-29T13:00:00Z',
    reply: 'Загрузка работает.',
  });
  render(<AdminSupport ticketId={ticketId} />);
  await screen.findByText('Загрузка работает.');
  expect(screen.getByText(ticket.message)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Все обращения' }).getAttribute('href'),
  ).toBe('/admin/support');
  expect(screen.queryByLabelText('Ответ автору')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([['v1/admin/support/' + ticketId]]);
});

test('opening a ticket uses the protected resource, then refreshes its saved answer', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(ticket)
    .mockResolvedValueOnce({ answered: true })
    .mockResolvedValueOnce({ ...ticket, reply: 'Ответ сохранён.' });
  render(<AdminSupport ticketId={ticketId} />);
  fireEvent.change(await screen.findByLabelText('Ответ автору'), {
    target: { value: 'Ответ сохранён.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Ответить' }));
  await screen.findByRole('heading', { name: 'Ответ поддержки' });
  expect(screen.getByText('Ответ сохранён.')).toBeTruthy();
  expect(screen.queryByLabelText('Ответ автору')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([
    ['v1/admin/support/' + ticketId],
    [
      'v1/admin/support/' + ticketId + '/reply',
      'POST',
      { reply: 'Ответ сохранён.' },
    ],
    ['v1/admin/support/' + ticketId],
  ]);
});

test('a private link handles denied access without loading the support queue', async () => {
  vi.mocked(api).mockRejectedValue(new ApiError('Forbidden', 403));
  render(<AdminSupport ticketId={ticketId} />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'доступ администратора',
  );
  expect(screen.queryByLabelText('Ответ автору')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([['v1/admin/support/' + ticketId]]);
});

test('a malformed ticket link does not request any private data', () => {
  render(<AdminSupport ticketId="../private" />);
  expect(screen.getByRole('alert').textContent).toContain(
    'Некорректная ссылка',
  );
  expect(api).not.toHaveBeenCalled();
});

test.each([401, 403])(
  'losing access while replying hides the support queue (%i)',
  async (status) => {
    const ticket = {
      id: 'ticket',
      topic: 'login',
      createdAt: '2026-11-01T12:00:00Z',
      message: 'Не могу войти в кабинет.',
    };
    vi.mocked(api)
      .mockResolvedValueOnce({ items: [ticket], nextCursor: null })
      .mockRejectedValueOnce(new ApiError('Denied', status));
    render(<AdminSupport />);
    fireEvent.change(await screen.findByLabelText('Ответ автору'), {
      target: { value: 'Ответ для проверки.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ответить' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      status === 401 ? 'Войдите снова' : 'доступ администратора',
    );
    expect(screen.queryByText(ticket.message)).toBeNull();
    expect(screen.queryByLabelText('Ответ автору')).toBeNull();
    if (status === 401)
      expect(
        screen
          .getByRole('link', { name: 'Войти в аккаунт' })
          .getAttribute('href'),
      ).toBe('/account');
  },
);
