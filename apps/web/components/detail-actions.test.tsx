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

test.each(['long_rent', 'short_rent'])(
  'rental contact labels refer to the author for %s',
  async (dealType) => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === 'v1/auth/me') throw new ApiError('Гость', 401);
      return {};
    });
    render(
      <DetailActions
        id="listing"
        messagesAllowed
        callsAllowed={false}
        listing={{
          title: 'Квартира',
          address: 'Москва',
          price: 40_000,
          dealType,
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Связаться с автором' }),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Написать автору' }));
    expect(await screen.findByLabelText('Сообщение автору')).toBeDefined();
    expect(screen.queryByLabelText('Сообщение продавцу')).toBeNull();
  },
);

test('a guest can choose a question and sees why signing in is required', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me') throw new ApiError('Гость', 401);
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  const write = screen.getByRole('button', { name: 'Написать автору' });
  fireEvent.click(write);
  await screen.findByText(
    'Войдите на РАУИ, чтобы отправить вопрос и получить ответ автора в чате',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Объявление актуально?' }),
  );
  const field =
    screen.getByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
  expect(field.value).toBe('Объявление актуально?');
  const signIn = screen.getByRole('button', { name: 'Войти' });
  fireEvent.click(signIn);
  const prompt = await screen.findByRole('dialog', {
    name: 'Войдите на РАУИ, чтобы отправить вопрос и получить ответ автора в чате',
  });
  expect(field.value).toBe('Объявление актуально?');
  fireEvent(prompt, new Event('cancel', { cancelable: true }));
  await vi.waitFor(() => expect(document.activeElement).toBe(signIn));
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path === 'v1/account/inquiries/listing'),
  ).toBe(false);
  await vi.waitFor(() =>
    expect(history.state?.rauiAccountAction).toBeUndefined(),
  );
});

test('a pending account can check its status and send the draft once approved', async () => {
  let registrationState: 'pending' | 'approved' = 'pending';
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me')
      return { id: 'buyer', registration_approval_state: registrationState };
    if (path === 'v1/account/inquiries/listing') return { threadId: 'thread' };
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  const write = screen.getByRole('button', { name: 'Написать автору' });
  fireEvent.click(write);
  await screen.findByText(
    'Аккаунт на проверке. Отправка станет доступна после одобрения.',
  );
  expect(
    screen
      .getByRole('link', { name: 'Проверить статус в кабинете' })
      .getAttribute('href'),
  ).toBe('/account');
  expect(
    screen.queryByRole('button', { name: 'Отправить сообщение' }),
  ).toBeNull();
  const draft = 'Когда можно посмотреть?';
  const field =
    screen.getByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
  fireEvent.change(field, { target: { value: draft } });
  fireEvent.submit(field.closest('form')!);
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path === 'v1/account/inquiries/listing'),
  ).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Закрыть сообщение' }));
  registrationState = 'approved';
  fireEvent.click(write);
  const send = await screen.findByRole('button', {
    name: 'Отправить сообщение',
  });
  expect(
    screen.getByLabelText<HTMLTextAreaElement>('Сообщение продавцу').value,
  ).toBe(draft);
  fireEvent.click(send);
  await screen.findByText(
    'Сообщение отправлено. Переписка доступна в аккаунте.',
  );
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([path]) => path === 'v1/account/inquiries/listing'),
  ).toHaveLength(1);
});

test('an expired session keeps the draft when the user cancels sign-in', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me') return { id: 'buyer' };
    if (path === 'v1/account/inquiries/listing')
      throw new ApiError('Гость', 401);
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Написать автору' }));
  const field =
    await screen.findByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
  const send = screen.getByRole('button', { name: 'Отправить сообщение' });
  fireEvent.change(field, { target: { value: 'Когда можно посмотреть?' } });
  fireEvent.click(send);
  const prompt = await screen.findByRole('dialog', {
    name: 'Войдите на РАУИ, чтобы отправить вопрос и получить ответ автора в чате',
  });
  expect(field.value).toBe('Когда можно посмотреть?');
  fireEvent(prompt, new Event('cancel', { cancelable: true }));
  await vi.waitFor(() =>
    expect(
      screen.queryByRole('dialog', {
        name: 'Войдите на РАУИ, чтобы отправить вопрос и получить ответ автора в чате',
      }),
    ).toBeNull(),
  );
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
    if (path === 'v1/auth/me') return { id: 'buyer' };
    if (path === 'v1/account/inquiries/listing') await pending;
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed callsAllowed={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Написать автору' }));
  const field =
    await screen.findByLabelText<HTMLTextAreaElement>('Сообщение продавцу');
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
  expect(screen.getByRole('button', { name: 'Написать автору' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Показать телефон' })).toBeNull();
  expect(api).not.toHaveBeenCalledWith('v1/listings/listing/public/contact');
});

test('a guest reveals both current numbers in order on a calls-only listing', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/analytics/events') throw new ApiError('Гость', 401);
    if (path === 'v1/listings/listing/public/contact')
      return {
        messagesAllowed: false,
        phones: ['+74950000002', '+74950000001'],
      };
    return {};
  });
  render(<DetailActions id="listing" messagesAllowed={false} callsAllowed />);
  expect(screen.queryByRole('button', { name: 'Написать автору' })).toBeNull();
  expect(screen.queryByLabelText('Сообщение продавцу')).toBeNull();
  expect(screen.queryByRole('link', { name: /Телефон/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Показать телефон' }));
  const links = await screen.findAllByRole('link', { name: /Телефон [12]/ });
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'tel:+74950000002',
    'tel:+74950000001',
  ]);
  expect(screen.queryByRole('button', { name: 'Написать автору' })).toBeNull();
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
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/listings/listing/public/contact'
      ? { phones: [], messagesAllowed: true }
      : {},
  );
  fireEvent.click(screen.getByRole('button', { name: 'Показать телефон' }));
  await screen.findByRole('button', { name: 'Написать автору' });
  expect(
    vi
      .mocked(api)
      .mock.calls.some(
        ([path, , payload]) =>
          path.startsWith('v1/analytics/') &&
          typeof payload === 'object' &&
          payload !== null &&
          'kind' in payload &&
          payload.kind === 'contact_reveal',
      ),
  ).toBe(false);
  expect(screen.queryByRole('link', { name: /Телефон/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Показать телефон' })).toBeNull();
});

test.each([
  ['Добавить в избранное', 'favorite', 'Войдите, чтобы добавить в избранное'],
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
    expect(api).toHaveBeenCalledWith(
      'v1/account/collections/' + kind,
      'POST',
      { listingId: 'listing-target' },
      ...(kind === 'favorite' ? [{ requireSession: true }] : []),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await vi.waitFor(() =>
      expect(history.state?.rauiAccountAction).toBeUndefined(),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  },
);
