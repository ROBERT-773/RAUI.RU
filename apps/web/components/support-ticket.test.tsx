import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { NewSupportTicket, TicketStatus } from './support-ticket';
import { api, ApiError } from '../lib/client';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/');
});
test('a complaint keeps its listing and reuses the same private receipt when the response is lost', async () => {
  const id = crypto.randomUUID();
  vi.mocked(api)
    .mockResolvedValueOnce([{ id, favorite: false, note: null }])
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ id: crypto.randomUUID() });
  render(
    <NewSupportTicket
      signedIn
      initialTopic="complaint"
      listingId={id}
      articles={[]}
    />,
  );
  fireEvent.change(await screen.findByLabelText('Сообщение'), {
    target: { value: 'Исправьте адрес дома' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить жалобу' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Отправить жалобу' }));
  const link = await screen.findByRole('link', {
    name: 'Открыть моё обращение',
  });
  const submissions = vi
    .mocked(api)
    .mock.calls.filter(([url]) => url === 'v1/support/tickets');
  expect(submissions).toHaveLength(2);
  const [first, second] = submissions;
  expect(first).toEqual(second);
  expect(first?.[2]).toMatchObject({
    listingId: id,
    topic: 'complaint',
    message: 'Исправьте адрес дома',
  });
  expect(link.getAttribute('href')).toBe(
    '/support/status#' + (first?.[2] as { receipt: string }).receipt,
  );
});
test('a personal link retrieves the reply and omits the receipt from the API URL', async () => {
  const receipt = crypto.randomUUID();
  window.history.replaceState(null, '', '/support/status#' + receipt);
  vi.mocked(api).mockResolvedValueOnce({
    topic: 'login',
    message: 'Вопрос о кабинете',
    reply: 'Ответ от поддержки',
  });
  render(<TicketStatus />);
  await screen.findByText('Ответ от поддержки');
  expect(api).toHaveBeenCalledWith('v1/support/tickets/status', 'POST', {
    receipt,
  });
});
test.each(['', '#content', '#page-top'])(
  'explains how to find the receipt on a direct visit %s',
  async (hash) => {
    window.history.replaceState(null, '', '/support/status' + hash);
    render(<TicketStatus />);
    await screen.findByText(/Чтобы увидеть ответ, откройте личную ссылку/);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'В поддержку' }).getAttribute('href'),
    ).toBe('/support');
    expect(api).not.toHaveBeenCalled();
  },
);
test('rejects an incomplete link without a request', async () => {
  window.history.replaceState(null, '', '/support/status#malformed');
  render(<TicketStatus />);
  expect((await screen.findByRole('alert')).textContent).toContain('целиком');
  expect(api).not.toHaveBeenCalled();
});
test.each([400, 404])(
  'returns to support if the receipt is not accepted (%s)',
  async (status) => {
    window.history.replaceState(
      null,
      '',
      '/support/status#' + crypto.randomUUID(),
    );
    vi.mocked(api).mockRejectedValueOnce(new ApiError('invalid', status));
    render(<TicketStatus />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Обращение не найдено',
    );
    expect(
      screen.getByRole('link', { name: 'В поддержку' }).getAttribute('href'),
    ).toBe('/support');
    expect(screen.queryByRole('button')).toBeNull();
  },
);
test('retries a transient failure and updates a pending reply', async () => {
  const receipt = crypto.randomUUID();
  window.history.replaceState(null, '', '/support/status#' + receipt);
  const ticket = { topic: 'login', message: 'Вопрос о входе', reply: null };
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError('offline', 503))
    .mockResolvedValueOnce(ticket)
    .mockResolvedValueOnce({ ...ticket, reply: 'Можно войти по ID' });
  render(<TicketStatus />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось проверить',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Проверить ответ' }));
  await screen.findByText(/Обращение получено/);
  fireEvent.click(screen.getByRole('button', { name: 'Проверить ответ' }));
  await screen.findByText('Можно войти по ID');
  expect(screen.queryByRole('button')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual(
    Array(3).fill(['v1/support/tickets/status', 'POST', { receipt }]),
  );
});
