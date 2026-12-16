import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  within,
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
const emailRow = () =>
  within(screen.getByRole('region', { name: 'Подтверждение email' }));
const phoneRow = () =>
  within(screen.getByRole('region', { name: 'Подтверждение телефона' }));
test.each([null, '', '  '])(
  'missing contacts with stale dates cannot receive password links (%j)',
  async (missing) => {
    const stamp = '2026-12-01T10:00:00Z';
    vi.mocked(api).mockImplementation(async (path) =>
      path === 'v1/auth/me'
        ? {
            ...user,
            email: missing,
            phone: missing,
            email_verified_at: stamp,
            phone_verified_at: stamp,
            phone_sign_in_enrolled_at: stamp,
            passwordChangeMode: 'recovery-link',
          }
        : {},
    );
    render(<AccountProfile resetLinkAvailable emailAvailable smsAvailable />);
    await screen.findByText('Почта не указана');
    expect(screen.getByText('Номер не указан')).toBeTruthy();
    expect(screen.queryByText('Подтверждён')).toBeNull();
    expect(
      screen.queryByText(
        /Дата подтверждения|по SMS подключён|Установить или сменить пароль/,
      ),
    ).toBeNull();
    expect(
      emailRow()
        .getByRole('link', { name: 'Написать в поддержку' })
        .getAttribute('href'),
    ).toBe('/support');
    expect(phoneRow().getAllByRole('button')).toHaveLength(1);
    expect(
      phoneRow().getByRole('button', { name: 'Добавить номер' }),
    ).toBeTruthy();
  },
);
test('first email opens an empty form without suggesting delivery to an absent address', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? {
          ...user,
          email: null,
          email_verified_at: 'now',
          passwordChangeMode: 'recent-code',
        }
      : {},
  );
  render(<AccountProfile />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Добавить почту' }),
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Добавить почту' }));
  expect(dialog.getByLabelText('Новый адрес почты')).toBeTruthy();
  expect(dialog.queryByText(/Отправим ссылку для подтверждения на/)).toBeNull();
});
test('inline counter ignores stale verification dates without contacts', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? {
          ...user,
          email: '  ',
          phone: null,
          email_verified_at: 'now',
          phone_verified_at: 'now',
        }
      : {},
  );
  render(<AccountProfile contactsOnly />);
  await screen.findByText(/0 из 2 контактов подтверждено/);
  expect(
    screen.queryByText(/последнее письмо|Отправить ссылку повторно/),
  ).toBeNull();
});
async function openPhone() {
  await screen.findByRole('region', { name: 'Подтверждение телефона' });
  fireEvent.click(
    phoneRow().getByRole('button', { name: /^(Подтвердить|Добавить номер)$/ }),
  );
}
async function requestLink() {
  fireEvent.click(emailRow().getByRole('button', { name: 'Подтвердить' }));
  return emailRow().findByRole('button', { name: 'Подтвердить email' });
}
const user = {
  email: 'owner@example.test',
  phone: null,
  role: 'owner',
  email_verified_at: null,
  phone_verified_at: null,
  registration_approval_state: 'pending',
  registration_approval_reason: null,
};

test('email-only onboarding finishes the contact step without a phone', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? { ...user, email_verified_at: 'now', registrationPhoneRequired: false }
      : { numericOtp: { available: false }, legacyToken: { available: false } },
  );
  render(<AccountProfile />);
  await screen.findByText(user.email);
  expect(
    screen.getByRole('region', { name: 'Подтверждение телефона' }).id,
  ).toBe('verify-primary-phone');
  expect(screen.queryByText(/Подтвердите телефон/)).toBeNull();
});

test('sends a password change link to the verified email of the current profile on request', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? { ...user, email_verified_at: 'now' }
      : { accepted: true },
  );
  render(<AccountProfile resetLinkAvailable />);
  const action = await screen.findByRole('button', {
    name: 'Установить или сменить пароль',
  });
  expect(api).not.toHaveBeenCalledWith(
    'v1/auth/password-reset',
    'POST',
    expect.anything(),
  );
  fireEvent.click(action);
  expect(
    await screen.findByText(/Откройте письмо для смены пароля/),
  ).toBeTruthy();
  expect(api).toHaveBeenCalledWith('v1/auth/password-reset', 'POST', {
    email: user.email,
  });
});
test('saves a regular cabinet role for the current profile and refreshes its permissions', async () => {
  const id = '83c04d19-7531-44db-9ba2-7e776cb202bd';
  let role = 'owner';
  const refresh = vi.fn();
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me')
      return {
        ...user,
        id,
        role,
        canChangeRole: true,
        registration_approval_state: 'approved',
      };
    if (path === 'v1/auth/role') role = 'agent';
    return {};
  });
  render(<AccountProfile onRefresh={refresh} />);
  const select = await screen.findByRole('combobox', { name: 'Тип кабинета' });
  expect(within(select).queryByText('Администратор')).toBeNull();
  fireEvent.change(select, { target: { value: 'agent' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить роль' }));
  await screen.findByText('Тип кабинета сохранён.');
  expect(api).toHaveBeenCalledWith('v1/auth/role', 'POST', {
    expectedUserId: id,
    previousRole: 'owner',
    role: 'agent',
  });
  expect(refresh).toHaveBeenCalled();
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('a profile using recovery links does not offer to send mail when delivery is off', async () => {
  vi.mocked(api).mockResolvedValue({
    ...user,
    email_verified_at: 'now',
    passwordChangeMode: 'recovery-link',
  });
  render(<AccountProfile />);
  await screen.findByText(
    'Отправка ссылки для смены пароля временно недоступна.',
  );
  expect(
    screen.queryByRole('button', { name: 'Установить или сменить пароль' }),
  ).toBeNull();
});

test('a recently verified buyer sets a password in the cabinet without requesting another email', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? {
          ...user,
          role: 'buyer',
          email_verified_at: 'now',
          passwordChangeMode: 'recent-code',
        }
      : path === 'v1/auth/password'
        ? { csrfToken: 'new-session' }
        : {},
  );
  render(<AccountProfile />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Установить или сменить пароль',
    }),
  );
  expect(screen.queryByLabelText('Текущий пароль')).toBeNull();
  fireEvent.change(screen.getByLabelText('Новый пароль'), {
    target: { value: 'Test-password-42!' },
  });
  fireEvent.change(screen.getByLabelText('Повторите новый пароль'), {
    target: { value: 'Test-password-42!' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить пароль' }));
  expect(await screen.findByText('Пароль сохранён.')).toBeTruthy();
  expect(api).toHaveBeenCalledWith('v1/auth/password', 'POST', {
    password: 'Test-password-42!',
  });
  expect(api).not.toHaveBeenCalledWith(
    'v1/auth/password-reset',
    'POST',
    expect.anything(),
  );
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
test.each([
  ['now', null, 'Телефон', 'Подтвердите телефон.'],
  [null, 'now', 'Email', 'Подтвердите email.'],
] as const)(
  'opens the outstanding verification step from the listings page',
  async (email, phone, heading, instruction) => {
    vi.mocked(api).mockResolvedValue({
      ...user,
      id: 'test-seller',
      email_verified_at: email,
      phone: phone ? '+79990000001' : null,
      phone_verified_at: phone,
    });
    render(<AccountProfile focusContacts />);
    const next = await screen.findByRole('heading', {
      name: heading,
    });
    expect(document.activeElement).toBe(next);
    expect(
      screen.getByText(instruction + ' Затем сотрудник проверит заявку.'),
    ).toBeTruthy();
  },
);

test('tells an applicant with both contacts verified to wait for a decision', async () => {
  vi.mocked(api).mockResolvedValue({
    ...user,
    email_verified_at: 'now',
    phone: '+79990000001',
    phone_verified_at: 'now',
  });
  render(<AccountProfile />);
  await screen.findByText(
    'Контакты подтверждены. Заявка ожидает одобрения сотрудника.',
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
  fireEvent.click(await requestLink());
  await screen.findByRole('alert');
  expect(
    (
      emailRow().getByRole('button', {
        name: 'Подтвердить email',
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
  await openPhone();
  fireEvent.click(
    await screen.findByRole('button', { name: 'У меня есть код из сообщения' }),
  );
  fireEvent.change(screen.getByLabelText('Код из сообщения'), {
    target: { value: 'a'.repeat(43) },
  });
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
      : path.endsWith('/capabilities')
        ? { numericOtp: { available: false } }
        : new Promise((resolve) => {
            finish = resolve;
          }),
  );
  const view = render(<AccountProfile onRefresh={refresh} />);
  await screen.findByText('owner@example.test');
  await openPhone();
  fireEvent.click(
    await screen.findByRole('button', { name: 'У меня есть код из сообщения' }),
  );
  fireEvent.change(screen.getByLabelText('Код из сообщения'), {
    target: { value: 'a'.repeat(43) },
  });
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
      : path.endsWith('/capabilities')
        ? { numericOtp: { available: false } }
        : new Promise((resolve) => {
            finish = resolve;
          }),
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  const button = await requestLink();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(
    vi.mocked(api).mock.calls.filter(([path]) => path.endsWith('/email')),
  ).toHaveLength(1);
  await act(async () => finish({ accepted: true }));
  await screen.findByText(/Ссылка действует 24 часа/);
  expect(emailRow().queryByLabelText('Код из письма')).toBeNull();
  expect(
    emailRow().getByRole('button', { name: 'Отправить ссылку повторно' }),
  ).toBeTruthy();
  expect(screen.queryByLabelText('Код из сообщения')).toBeNull();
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
  await openPhone();
  fireEvent.click(
    await screen.findByRole('button', { name: 'У меня есть код из сообщения' }),
  );
  fireEvent.change(screen.getByLabelText('Код из сообщения'), {
    target: { value: 'b'.repeat(43) },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  await screen.findByText('Обновление недоступно');
  expect(refresh).not.toHaveBeenCalled();
  expect(screen.getAllByText('Не подтверждён')).toHaveLength(2);
});
test('normalizes domestic numbers in the fallback form without marking them verified', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me' ? user : { accepted: true },
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  await openPhone();
  fireEvent.change(screen.getByLabelText('Номер телефона'), {
    target: { value: '8 (999) 123-45-67' },
  });
  fireEvent.click(phoneRow().getByRole('button', { name: 'Отправить код' }));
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
  fireEvent.click(await requestLink());
  await screen.findByRole('alert');
  expect(expired).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').textContent).toContain(
    'owner@example.test',
  );
});
test('accepted legacy phone token does not claim this profile is verified when refreshed contact is unverified', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me' ? user : { ok: true },
  );
  render(<AccountProfile />);
  await screen.findByText('owner@example.test');
  await openPhone();
  fireEvent.click(
    await screen.findByRole('button', { name: 'У меня есть код из сообщения' }),
  );
  fireEvent.change(screen.getByLabelText('Код из сообщения'), {
    target: { value: 'c'.repeat(43) },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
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
    await openPhone();
    await screen.findByLabelText('Номер телефона');
    expect(screen.queryByLabelText('Код из сообщения')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'У меня есть код из сообщения' }),
    );
    expect(
      screen.getByLabelText('Код из сообщения').getAttribute('minlength'),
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
  await openPhone();
  await screen.findByLabelText('Номер телефона для SMS');
  fireEvent.change(screen.getByLabelText('Номер телефона для SMS'), {
    target: { value: '+79991234567' },
  });
  fireEvent.click(phoneRow().getByRole('button', { name: 'Отправить код' }));
  await screen.findByLabelText('SMS-код из 6 цифр');
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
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
  await openPhone();
  await act(async () => finish(numericCapability));
  expect(screen.queryByLabelText('Номер телефона для SMS')).toBeNull();
  expect(screen.getByLabelText('Номер телефона')).toBeTruthy();
});

test('seeker profile uses approved role wording and explains available actions', async () => {
  vi.mocked(api).mockResolvedValue({ ...user, role: 'buyer' });
  render(<AccountProfile />);
  expect(await screen.findByText('Роль: Ищу недвижимость')).toBeTruthy();
  expect(screen.getByText(/Сохраняйте интересные объекты/)).toBeTruthy();
});

test.each([
  ['pending', null, 'Email'],
  ['approved', 'now', 'Связь по объявлениям'],
] as const)(
  'a late %s profile preserves focus the user moved while details were loading',
  async (approval, verified, heading) => {
    let release: (value: unknown) => void = () => {};
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === 'v1/auth/me')
        return new Promise((resolve) => {
          release = resolve;
        });
      return {};
    });
    render(
      <>
        <button>Меню кабинета</button>
        <AccountProfile focusContacts />
      </>,
    );
    const menu = screen.getByRole('button', { name: 'Меню кабинета' });
    menu.focus();
    await act(async () =>
      release({
        ...user,
        id: 'test-seller',
        registration_approval_state: approval,
        email_verified_at: verified,
        phone: verified ? '+79990000001' : null,
        phone_verified_at: verified,
      }),
    );
    await screen.findByRole('heading', { name: heading });
    expect(document.activeElement).toBe(menu);
  },
);

test('a background profile does not move focus when the missing contact step loads', async () => {
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden');
  try {
    vi.mocked(api).mockResolvedValue({ ...user, id: 'test-seller' });
    render(<AccountProfile focusContacts />);
    await screen.findByRole('heading', { name: 'Email' });
    await act(async () => {});
    expect(document.activeElement).toBe(document.body);
  } finally {
    visibility.mockRestore();
  }
});

test('automatic registration explains that verifying email opens the cabinet', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? {
          ...user,
          email_verified_at: null,
          registrationPhoneRequired: false,
          registrationAutoApproveEmail: true,
        }
      : { numericOtp: { available: false }, legacyToken: { available: false } },
  );
  render(<AccountProfile />);
  await screen.findByText(
    'После подтверждения почты регистрация будет одобрена автоматически.',
  );
  expect(screen.queryByText(/сотрудник/i)).toBeNull();
});
