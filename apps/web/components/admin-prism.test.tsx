import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { api, ApiError } from '../lib/client';
import AdminPrism from './admin-prism';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const endpoint = 'v1/admin/prism';
const mock = vi.mocked(api);
const sample = {
  enabled: true,
  sessions: 20,
  helpful: 6,
  unhelpful: 2,
  supportSessions: 3,
  events: {
    open: 13,
    reopen: 9,
    close: 14,
    question: 26,
    quick: 18,
    support: 7,
  },
  topics: [
    { topic: 'search', count: 17 },
    { topic: 'publish', count: 27 },
  ],
  comments: [
    { topic: 'search', helpful: true, comment: 'Нашёл фильтр.' },
    {
      topic: 'unrecognized',
      helpful: false,
      comment: '<script>test()</script>',
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const trigger = () =>
  screen.findByRole('switch', { name: 'Показывать Призму на сайте' });

test('a rollout lock prevents enabling the guide from the dashboard', async () => {
  mock.mockResolvedValue({ ...sample, enabled: false, rolloutLocked: true });
  render(<AdminPrism onDenied={vi.fn()} />);
  const button = await trigger();
  expect(button.getAttribute('aria-checked')).toBe('false');
  expect(button.hasAttribute('disabled')).toBe(true);
  screen.getByText('Включение Призмы заблокировано на сервере.');
  fireEvent.click(button);
  expect(mock).toHaveBeenCalledTimes(1);
});

test('displays 30-day feedback rates, distinct support sessions, popular topics and safe plain text', async () => {
  mock.mockResolvedValue(sample);
  render(<AdminPrism onDenied={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toContain('Загружаем');
  expect((await trigger()).getAttribute('aria-checked')).toBe('true');
  expect(mock).toHaveBeenCalledWith(
    endpoint,
    'GET',
    undefined,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  screen.getByText('Последние 30 дней');
  screen.getByText(/^75\s*%$/);
  screen.getByText(/^15\s*%$/);
  screen.getByText('6 из 8 оценок');
  expect(
    screen.getAllByText('Повторные открытия')[0]?.parentElement?.textContent,
  ).toContain('9');
  expect(screen.getByText('В том же сеансе').closest('details')).toBeNull();
  screen.getByText('3 из 20 сеансов');
  expect(
    screen.getByRole('list', { name: 'Популярные темы' }).firstElementChild
      ?.textContent,
  ).toContain('Размещение объявления');
  screen.getByText('<script>test()</script>');
  screen.getByText('Другое');
  expect(document.querySelector('script')).toBeNull();
  fireEvent.click(screen.getByText('Все действия в чате'));
  expect(
    screen.getByText('Помогло', { selector: 'dt' }).parentElement?.textContent,
  ).toBe('Помогло6');
  expect(
    screen.getByText('Не помогло', { selector: 'dt' }).parentElement
      ?.textContent,
  ).toBe('Не помогло2');
  expect(
    screen.getByText('Быстрые ответы').parentElement?.textContent,
  ).toContain('18');
  expect(
    screen.getByText('Переходы в поддержку').parentElement?.textContent,
  ).toContain('7');
});

test('empty samples have no invented percentages or user comments', async () => {
  mock.mockResolvedValue({
    ...sample,
    sessions: 0,
    helpful: 0,
    unhelpful: 0,
    supportSessions: 0,
    topics: [],
    comments: [],
    events: { open: 0, reopen: 0, close: 0, question: 0, quick: 0, support: 0 },
  });
  render(<AdminPrism onDenied={vi.fn()} />);
  await trigger();
  expect(screen.getAllByText('—')).toHaveLength(2);
  screen.getByText('Нет оценок');
  screen.getByText('Нет сеансов');
  screen.getByText('Пока нет вопросов и быстрых ответов.');
  screen.getByText('Пользователи пока не оставили комментариев.');
});

test('cancel and Escape retain enabled state, then confirmed shutdown and reactivation use authenticated PUT', async () => {
  mock
    .mockResolvedValueOnce(sample)
    .mockResolvedValueOnce({ enabled: false })
    .mockResolvedValueOnce({ enabled: true });
  render(<AdminPrism onDenied={vi.fn()} />);
  const button = await trigger();
  fireEvent.click(button);
  const cancel = screen.getByRole('button', { name: 'Отмена' });
  expect(document.activeElement).toBe(cancel);
  fireEvent.keyDown(cancel, { key: 'Escape' });
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
  expect(mock).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  const group = screen.getByRole('group', { name: 'Отключить Призму?' });
  fireEvent.click(within(group).getByRole('button', { name: 'Отключить' }));
  await screen.findByText('Призма отключена.');
  expect(button.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(button);
  await screen.findByText('Призма включена.');
  expect(button.getAttribute('aria-checked')).toBe('true');
  for (const enabled of [false, true]) {
    expect(mock).toHaveBeenCalledWith(
      endpoint,
      'PUT',
      { enabled },
      expect.objectContaining({
        requireSession: true,
        signal: expect.any(AbortSignal),
      }),
    );
  }
  expect(mock).toHaveBeenCalledTimes(3);
});

test('loading error is recoverable, refresh reloads without writing', async () => {
  mock
    .mockRejectedValueOnce(Error('private failure'))
    .mockResolvedValueOnce(sample)
    .mockResolvedValueOnce({ ...sample, enabled: false });
  render(<AdminPrism onDenied={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Не удалось загрузить статистику Призмы.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  const button = await trigger();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  await waitFor(() =>
    expect(button.getAttribute('aria-checked')).toBe('false'),
  );
  expect(mock.mock.calls.map((c) => c[1])).toEqual(['GET', 'GET', 'GET']);
});

test('an unconfirmed PUT is not treated as success and retry checks the state before any new write', async () => {
  mock
    .mockResolvedValueOnce(sample)
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ ...sample, enabled: false });
  render(<AdminPrism onDenied={vi.fn()} />);
  fireEvent.click(await trigger());
  fireEvent.click(screen.getByRole('button', { name: 'Отключить' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось подтвердить',
  );
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect((await trigger()).getAttribute('aria-checked')).toBe('false');
  expect(mock.mock.calls.map((c) => c[1])).toEqual(['GET', 'PUT', 'GET']);
});

test.each([401, 403])(
  'clears private data on revoked access %s',
  async (status) => {
    mock
      .mockResolvedValueOnce(sample)
      .mockRejectedValueOnce(new ApiError('denied', status));
    const denied = vi.fn();
    render(<AdminPrism onDenied={denied} />);
    await screen.findByText('Нашёл фильтр.');
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
    await waitFor(() => expect(denied).toHaveBeenCalledOnce());
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('Нашёл фильтр.')).toBeNull();
  },
);

test('does not send a second write while awaiting the server and aborts on unmount', async () => {
  mock
    .mockResolvedValueOnce({ ...sample, enabled: false })
    .mockImplementationOnce(() => new Promise(() => {}));
  const { unmount } = render(<AdminPrism onDenied={vi.fn()} />);
  const button = await trigger();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button.getAttribute('aria-checked')).toBe('false');
  expect(mock).toHaveBeenCalledTimes(2);
  const signal = mock.mock.calls[1]?.[3]?.signal;
  unmount();
  expect(signal?.aborted).toBe(true);
});

test('one rating and one session use the Russian singular and do not round down to unknown', async () => {
  mock.mockResolvedValue({
    ...sample,
    sessions: 1,
    helpful: 0,
    unhelpful: 1,
    supportSessions: 1,
  });
  render(<AdminPrism onDenied={vi.fn()} />);
  await trigger();
  screen.getByText('0 из 1 оценки');
  screen.getByText('1 из 1 сеанса');
  screen.getByText(/^0\s*%$/);
  screen.getByText(/^100\s*%$/);
});
test('a malformed response is handled without rendering broken charts', async () => {
  mock.mockResolvedValue({
    ...sample,
    comments: [{ topic: 'unknown', comment: {} }],
  });
  render(<AdminPrism onDenied={vi.fn()} />);
  await screen.findByRole('alert');
  expect(screen.queryByRole('switch')).toBeNull();
});
