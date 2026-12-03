import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  act,
} from '@testing-library/react';
import AccountProfile from './account-profile';
import { api } from '../lib/client';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
const user = {
  email: 'owner@example.test',
  phone: null,
  role: 'owner',
  email_verified_at: null,
  phone_verified_at: null,
  registration_approval_state: 'pending',
  registration_approval_reason: null,
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
test('the profile preserves a typed listing contact on rerender and saves it directly', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me')
      return {
        ...user,
        phone: '+79990000001',
        email_verified_at: 'now',
        phone_verified_at: 'now',
        registration_approval_state: 'approved',
      };
    if (path === 'v1/account/contact-settings')
      return {
        mode: 'messages',
        phones: [{ id: 'primary', phone: '+79990000001', primary: true }],
      };
    if (path === 'v1/account/contact-phones')
      return {
        mode: 'messages',
        phones: [
          {
            id: 'primary',
            phone: '+79990000001',
            primary: true,
            verified: true,
          },
          {
            id: 'extra',
            phone: '+79990000002',
            primary: false,
            verified: false,
          },
        ],
      };
    return {};
  });
  const page = render(<AccountProfile onRefresh={() => {}} />);
  await screen.findByRole('combobox', {
    name: 'Способ связи для всех объявлений',
  });
  fireEvent.change(screen.getByLabelText('Дополнительный номер'), {
    target: { value: '+79990000002' },
  });
  page.rerender(<AccountProfile onRefresh={() => {}} />);
  expect(
    screen.getByLabelText<HTMLInputElement>('Дополнительный номер').value,
  ).toBe('+79990000002');
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить номер' }));
  expect(
    await screen.findByText('Дополнительный номер сохранён.'),
  ).toBeTruthy();
  expect(api).toHaveBeenCalledWith('v1/account/contact-phones', 'POST', {
    phone: '+79990000002',
  });
  expect(screen.queryByLabelText('Код для дополнительного номера')).toBeNull();
  expect(
    vi
      .mocked(api)
      .mock.calls.filter(([path]) => path === 'v1/account/contact-settings'),
  ).toHaveLength(1);
});

test('shows persisted contact and independent pending approval states', async () => {
  vi.mocked(api).mockResolvedValue(user);
  render(<AccountProfile />);
  await screen.findByText('Ожидает одобрения сотрудника');
  expect(screen.getByText('owner@example.test')).toBeTruthy();
  expect(screen.getAllByText('Не подтверждён').length).toBe(2);
});
test('tells an applicant with both contacts verified to wait for a decision', async () => {
  vi.mocked(api).mockResolvedValue({
    ...user,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  });
  render(<AccountProfile />);
  await screen.findByText(
    'Контакты подтверждены. Доступ откроется после одобрения сотрудником.',
  );
  expect(screen.queryByText(/Подтвердите email и телефон/)).toBeNull();
});
test('provider failure leaves request controls usable without claiming delivery', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me') return user;
    throw new Error('Подтверждение недоступно');
  });
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  fireEvent.click(
    screen.getByRole('button', { name: 'Запросить подтверждение email' }),
  );
  await screen.findByRole('alert');
  expect(
    (
      screen.getByRole('button', {
        name: 'Запросить подтверждение email',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});
test('phone confirmation refreshes persisted state before notifying parent', async () => {
  let reads = 0;
  const refresh = vi.fn();
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? ++reads === 1
        ? user
        : { ...user, phone: '+79991234567', phone_verified_at: 'now' }
      : { ok: true },
  );
  render(<AccountProfile onRefresh={refresh} />);
  await screen.findByText('owner@example.test');
  fireEvent.change(
    screen.getByLabelText('Код подтверждения телефона из сообщения'),
    { target: { value: 'a'.repeat(43) } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  await screen.findByText('+79991234567');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith(
    'v1/auth/verification/phone/confirm',
    'POST',
    { token: 'a'.repeat(43) },
  );
});
test('unmounted confirmation cannot refresh parent or start another profile request', async () => {
  let finish!: (value: unknown) => void;
  const refresh = vi.fn();
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? user
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  const view = render(<AccountProfile onRefresh={refresh} />);
  await screen.findByText('owner@example.test');
  fireEvent.change(
    screen.getByLabelText('Код подтверждения телефона из сообщения'),
    { target: { value: 'a'.repeat(43) } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  view.unmount();
  await act(async () => finish({ ok: true }));
  expect(refresh).not.toHaveBeenCalled();
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path === 'v1/auth/me'),
  ).toHaveLength(1);
});
test('busy action prevents duplicate requests and reports acceptance only', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? user
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  const button = screen.getByRole('button', {
    name: 'Запросить подтверждение email',
  });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path.endsWith('/email')),
  ).toHaveLength(1);
  await act(async () => finish({ accepted: true }));
  await screen.findByText(/Запрос принят/);
});
test('rejected profile displays its own reason', async () => {
  vi.mocked(api).mockResolvedValue({
    ...user,
    registration_approval_state: 'rejected',
    registration_approval_reason: 'Проверьте данные',
  });
  render(<AccountProfile />);
  await screen.findByText('Проверьте данные');
  expect(screen.getByText('Регистрация отклонена')).toBeTruthy();
});
test('failed persisted refresh does not tell parent that confirmation state changed', async () => {
  let reads = 0;
  const refresh = vi.fn();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me') {
      if (++reads > 1) throw new Error('Обновление недоступно');
      return user;
    }
    return { ok: true };
  });
  render(<AccountProfile onRefresh={refresh} />);
  await screen.findByText('owner@example.test');
  fireEvent.change(
    screen.getByLabelText('Код подтверждения email из сообщения'),
    { target: { value: 'b'.repeat(43) } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить email' }));
  await screen.findByText('Обновление недоступно');
  expect(refresh).not.toHaveBeenCalled();
  expect(screen.getAllByText('Не подтверждён')).toHaveLength(2);
});
test('requests verification for the exact E164 phone and does not mark it verified', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me' ? user : { accepted: true },
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  fireEvent.change(screen.getByLabelText('Номер телефона'), {
    target: { value: '+79991234567' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Запросить подтверждение телефона' }),
  );
  await screen.findByText(/Запрос принят/);
  expect(api).toHaveBeenCalledWith('v1/auth/verification/phone', 'POST', {
    phone: '+79991234567',
  });
  expect(screen.getAllByText('Не подтверждён')).toHaveLength(2);
});
test('expired session during profile refresh notifies the parent', async () => {
  const expired = vi.fn();
  let reads = 0;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('/capabilities'))
      return { numericOtp: { available: false } };
    if (++reads === 1) return user;
    throw Object.assign(new Error('Войдите'), { status: 401 });
  });
  render(<AccountProfile onSessionExpired={expired} />);
  await screen.findByText('owner@example.test');
  fireEvent.click(screen.getByRole('button', { name: 'Обновить профиль' }));
  await screen.findByRole('alert');
  expect(expired).toHaveBeenCalledTimes(1);
});
test('expired session on initial load notifies but late unmounted failure does not', async () => {
  const expired = vi.fn();
  vi.mocked(api).mockRejectedValue(
    Object.assign(new Error('Войдите'), { status: 401 }),
  );
  const first = render(<AccountProfile onSessionExpired={expired} />);
  await screen.findByRole('alert');
  expect(expired).toHaveBeenCalledTimes(1);
  first.unmount();
  expired.mockClear();
  let reject!: (error: Error) => void;
  vi.mocked(api).mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  const second = render(<AccountProfile onSessionExpired={expired} />);
  second.unmount();
  await act(async () =>
    reject(Object.assign(new Error('Войдите'), { status: 401 })),
  );
  expect(expired).not.toHaveBeenCalled();
});
test('provider unavailability never expires the current session', async () => {
  const expired = vi.fn();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me') return user;
    throw Object.assign(new Error('Недоступно'), { status: 503 });
  });
  render(<AccountProfile onSessionExpired={expired} />);
  await screen.findByText('owner@example.test');
  fireEvent.click(
    screen.getByRole('button', { name: 'Запросить подтверждение email' }),
  );
  await screen.findByRole('alert');
  expect(expired).not.toHaveBeenCalled();
  expect(screen.getByText('owner@example.test')).toBeTruthy();
});
test('accepted email token does not claim this profile is verified when refreshed contact is unverified', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me' ? user : { ok: true },
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  fireEvent.change(
    screen.getByLabelText('Код подтверждения email из сообщения'),
    { target: { value: 'c'.repeat(43) } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить email' }));
  await screen.findByText(
    'Запрос обработан. Проверьте статус контакта в профиле.',
  );
  expect(screen.queryByText('Контакт подтверждён.')).toBeNull();
  expect(screen.getAllByText('Не подтверждён')).toHaveLength(2);
});

const numericCapability = {
  numericOtp: { available: true, reason: 'available' },
  legacyToken: { available: true },
};
for (const reason of ['disabled', 'unconfigured'])
  test(`${reason} keeps explicit long-token phone fallback`, async () => {
    vi.mocked(api).mockImplementation(async (path) =>
      path.endsWith('/capabilities')
        ? { ...numericCapability, numericOtp: { available: false, reason } }
        : user,
    );
    render(<AccountProfile />);
    await screen.findByText('Подтверждение коротким кодом пока недоступно.');
    expect(
      screen.getByText('Подтверждение телефона длинным токеном'),
    ).toBeTruthy();
    expect(
      screen
        .getByLabelText('Код подтверждения телефона из сообщения')
        .getAttribute('minlength'),
    ).toBe('43');
    expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  });
test('numeric phone confirmation refreshes timestamps without approving pending registration', async () => {
  let reads = 0;
  const refreshed = vi.fn();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('/capabilities')) return numericCapability;
    if (path === 'v1/auth/me')
      return ++reads === 1
        ? user
        : { ...user, phone: '+79991234567', phone_verified_at: 'now' };
    if (path.endsWith('/otp'))
      return {
        challengeId: '11111111-1111-4111-8111-111111111111',
        expiresAt: new Date(Date.now() + 300000).toISOString(),
        resendAfter: new Date(Date.now() + 60000).toISOString(),
        delivery: 'accepted',
      };
    return { verified: true };
  });
  render(<AccountProfile onRefresh={refreshed} />);
  await screen.findByLabelText('Номер телефона для SMS');
  fireEvent.change(screen.getByLabelText('Номер телефона для SMS'), {
    target: { value: '+79991234567' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Запросить SMS-код' }));
  await screen.findByLabelText('SMS-код из 6 цифр');
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить SMS-код' }));
  await screen.findByText('Контакт подтверждён.');
  expect(screen.getByText('Ожидает одобрения сотрудника')).toBeTruthy();
  expect(screen.getByText('Подтверждён')).toBeTruthy();
  expect(refreshed).toHaveBeenCalledTimes(1);
});
test('late capability for old identity cannot replace new identity fallback', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/capabilities')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : user,
  );
  const view = render(<AccountProfile key="old" />);
  await screen.findByText('owner@example.test');
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/capabilities')
      ? {
          ...numericCapability,
          numericOtp: { available: false, reason: 'disabled' },
        }
      : { ...user, email: 'new@example.test' },
  );
  view.rerender(<AccountProfile key="new" />);
  await screen.findByText('new@example.test');
  await act(async () => finish(numericCapability));
  expect(screen.queryByLabelText('Номер телефона для SMS')).toBeNull();
  expect(
    screen.getByText('Подтверждение коротким кодом пока недоступно.'),
  ).toBeTruthy();
});

test('seeker profile uses approved role wording and explains available actions', async () => {
  vi.mocked(api).mockResolvedValue({ ...user, role: 'buyer' });
  render(<AccountProfile />);
  expect(await screen.findByText('Роль: Ищу недвижимость')).toBeTruthy();
  expect(screen.getByText(/Сохраняйте интересные объекты/)).toBeTruthy();
});
