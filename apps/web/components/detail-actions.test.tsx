import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DetailActions, { ListingCollectionActions } from './detail-actions';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));
import { api, ApiError } from '../lib/client';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
  track: vi.fn(),
}));
beforeEach(() => vi.mocked(api).mockResolvedValue({}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('a guest keeps the draft and can cancel sign-in without sending it', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/account/inquiries/listing')
      throw new ApiError('Гость', 401);
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  const field =
    screen.getByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
  const send = screen.getByRole('button', { name: 'Отправить сообщение' });
  fireEvent.change(field, { target: { value: 'Когда можно посмотреть?' } });
  fireEvent.click(send);
  const prompt = await screen.findByRole('dialog', {
    name: 'Войдите, чтобы написать продавцу',
  });
  expect(field.value).toBe('Когда можно посмотреть?');
  fireEvent(prompt, new Event('cancel', { cancelable: true }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(field.value).toBe('Когда можно посмотреть?');
  expect(document.activeElement).toBe(send);
  expect(recordStatisticsGoal).not.toHaveBeenCalled();
  await vi.waitFor(() =>
    expect(history.state?.rauiAccountAction).toBeUndefined(),
  );
});

test('blocks a second send while the authenticated request is pending and clears only a sent draft', async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/account/inquiries/listing') await pending;
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  const field =
    screen.getByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
  const send = screen.getByRole('button', { name: 'Отправить сообщение' });
  fireEvent.change(field, { target: { value: 'Здравствуйте!' } });
  fireEvent.click(send);
  fireEvent.submit(send.closest('form')!);
  expect(field.readOnly).toBe(true);
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([p]) => p === 'v1/account/inquiries/listing'),
  ).toHaveLength(1);
  finish();
  await screen.findByText(
    'Сообщение отправлено. Переписка доступна в аккаунте.',
  );
  expect(field.value).toBe('');
  expect(field.readOnly).toBe(false);
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith('message_sent');
});

test('the price shortcut targets a focusable contact heading only for an available channel', () => {
  const { rerender } = render(
    <DetailActions id="listing" messagesAllowed={false} callsAllowed={false} />,
  );
  expect(
    screen.queryByRole('heading', { name: 'Связаться с продавцом' }),
  ).toBeNull();
  rerender(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  const heading = screen.getByRole('heading', {
    name: 'Связаться с продавцом',
  });
  expect(heading.id).toBe('seller-contact');
  heading.focus();
  expect(document.activeElement).toBe(heading);
});

test('messages-only listing offers a message without fetching telephone numbers', () => {
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  expect(screen.getByLabelText('Сообщение продавцу')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Показать телефон' })).toBeNull();
  expect(api).not.toHaveBeenCalledWith('v1/listings/listing/public/contact');
});

test('a guest reveals both current numbers in order on a calls-only listing', async () => {
  render(<DetailActions id="listing" messagesAllowed={false} callsAllowed />);
  expect(screen.queryByLabelText('Сообщение продавцу')).toBeNull();
  expect(screen.queryByRole('link', { name: /Телефон/ })).toBeNull();
  vi.mocked(api).mockResolvedValueOnce({
    messagesAllowed: false,
    phones: ['+74950000002', '+74950000001'],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Показать телефон' }));
  const links = await screen.findAllByRole('link', { name: /Телефон [12]/ });
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'tel:+74950000002',
    'tel:+74950000001',
  ]);
  expect(api).toHaveBeenCalledWith('v1/listings/listing/public/contact');
  for (const kind of ['view', 'contact_reveal'])
    expect(api).toHaveBeenCalledWith(
      'v1/analytics/public-events',
      'POST',
      expect.objectContaining({
        listingId: 'listing',
        kind,
        eventId: expect.any(String),
      }),
    );
});

test('when calls were disabled after opening the card, reveal offers the current message option', async () => {
  render(<DetailActions id="listing" messagesAllowed={false} callsAllowed />);
  vi.mocked(api).mockResolvedValueOnce({ phones: [], messagesAllowed: true });
  fireEvent.click(screen.getByRole('button', { name: 'Показать телефон' }));
  await screen.findByLabelText('Сообщение продавцу');
  expect(api).not.toHaveBeenCalledWith(
    'v1/analytics/public-events',
    'POST',
    expect.objectContaining({ kind: 'contact_reveal' }),
  );
  expect(screen.queryByRole('link', { name: /Телефон/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Показать телефон' })).toBeNull();
});

test.each([
  ['В избранное', 'favorite', 'Войдите, чтобы добавить в избранное'],
  ['Сравнить', 'compare', 'Войдите, чтобы добавить в сравнение'],
])(
  'opens sign-in for the selected listing action %s only after a 401',
  async (button, kind, heading) => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === 'v1/account/collections/' + kind)
        throw new ApiError('Гость', 401);
      return {};
    });
    render(<ListingCollectionActions id="listing-target" />);
    const trigger = screen.getByRole('button', { name: button });
    expect(api).not.toHaveBeenCalledWith('v1/auth/me');
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: heading });
    expect(api).toHaveBeenCalledWith('v1/account/collections/' + kind, 'POST', {
      listingId: 'listing-target',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await vi.waitFor(() =>
      expect(history.state?.rauiAccountAction).toBeUndefined(),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  },
);
