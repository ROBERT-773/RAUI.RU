import {
  checkRequiredSignupDocuments,
  requiredSignupCheckboxes,
} from './registration-documents.test-helpers';
import { afterEach, expect, test, vi } from 'vitest';
import { useLayoutEffect } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import Account from './account';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));
const profileCallbacks = vi.hoisted(() => ({
  expire: undefined as (() => void) | undefined,
}));
vi.mock('./account-profile', () => ({
  default: ({
    onRefresh,
    onSessionExpired,
  }: {
    onRefresh?: () => void;
    onSessionExpired?: () => void;
  }) => {
    profileCallbacks.expire = onSessionExpired;
    return <button onClick={onRefresh}>Обновить профиль</button>;
  },
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...attributes
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...attributes}>
      {children}
    </a>
  ),
}));
test('a new agent sees their card and daily work without opening contact settings', async () => {
  const requested: string[] = [];
  stubFetch('fetch', async (url) => {
    requested.push(url);
    return {
      ok: true,
      json: async () =>
        url.endsWith('/auth/me')
          ? {
              id: 'agent',
              public_id: '42',
              role: 'agent',
              display_name: 'Алексей',
              email_verified_at: 'now',
            }
          : url.endsWith('/professional-profile')
            ? { profile: null }
            : { items: [], cursor: null },
    };
  });
  render(<Account />);
  const card = within(
    // The first authenticated render also transforms the lazy workspace in Vitest.
    await screen.findByRole(
      'region',
      { name: 'Моя карточка' },
      { timeout: 5000 },
    ),
  );
  expect(
    await card.findByRole('link', { name: 'Добавить фото' }),
  ).toHaveProperty('hash', '#agent-photo');
  expect(
    screen.getByRole('heading', { name: 'Кабинет риелтора', level: 1 }),
  ).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Перейти к объектам' }),
  ).toHaveProperty('pathname', '/account/listings');
  expect(screen.queryByText('С чего начать в кабинете')).toBeNull();
  expect(
    screen.queryByText('Мой код для приглашения в организацию'),
  ).toBeNull();
  expect(
    requested.some((url) =>
      /organizations|collections\/favorite|feeds\/links/.test(url),
    ),
  ).toBe(false);
  const help = screen.getByRole('button', {
    name: 'Подсказка: Профиль и контакты',
  });
  fireEvent.pointerEnter(help.parentElement!.parentElement!, {
    pointerType: 'mouse',
  });
  expect((await screen.findByRole('tooltip')).textContent).toMatch(/телефон/i);
  fireEvent.keyDown(help, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(help);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.focus(help);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.blur(help);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('the public join link opens the registration form straight away', async () => {
  stubFetch('fetch', async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
  }));
  render(<Account compactEntry initialRegister />);
  await screen.findByRole('heading', { name: 'Создать аккаунт' });
  expect(screen.getByLabelText('Имя')).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Кто вы?' })).toBeTruthy();
});

test('requires a valid registration profile and each mandatory agreement', async () => {
  const fetch = vi.fn<(url: string) => Promise<unknown>>(async () => ({
    ok: false,
    status: 401,
  }));
  stubFetch('fetch', fetch);
  render(<Account initialRegister />);

  const submit = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Зарегистрироваться',
  });
  const role = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Кто вы?',
  });
  const fields = [
    {
      input: screen.getByLabelText<HTMLInputElement>('Имя'),
      invalid: 'А',
      valid: 'Анна',
    },
    {
      input: screen.getByLabelText<HTMLInputElement>('Email'),
      invalid: 'anna@example',
      valid: 'anna@example.test',
    },
    {
      input: screen.getByLabelText<HTMLInputElement>('Пароль'),
      invalid: '1234567',
      valid: 'fixture-password',
    },
  ];
  const agreements = requiredSignupCheckboxes();
  expect(role.required).toBe(true);
  expect(agreements).toHaveLength(3);
  expect(agreements.every((agreement) => agreement.required)).toBe(true);
  expect(submit.disabled).toBe(true);

  checkRequiredSignupDocuments();
  for (const { input, valid } of fields) {
    expect(input.required).toBe(true);
    fireEvent.change(input, { target: { value: valid } });
  }
  expect(submit.disabled).toBe(true);
  fireEvent.change(role, { target: { value: 'buyer' } });
  expect(submit.disabled).toBe(false);

  for (const { input, invalid, valid } of fields) {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: invalid } });
    expect(submit.disabled).toBe(true);
    expect(input.hasAttribute('aria-invalid')).toBe(false);

    fireEvent.blur(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const error = screen.getByRole('alert');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(
      error.id,
    );

    fireEvent.change(input, { target: { value: valid } });
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submit.disabled).toBe(false);
  }

  for (const agreement of agreements) {
    fireEvent.click(agreement);
    expect(submit.disabled).toBe(true);
    fireEvent.click(submit);
    fireEvent.click(agreement);
    expect(submit.disabled).toBe(false);
  }
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/register'))).toBe(
    false,
  );
});

test('submits registration once and uses the returned account session', async () => {
  const authenticated = vi.fn();
  const user = {
    id: 'new-buyer',
    public_id: '91',
    display_name: 'Анна',
    role: 'buyer',
  };
  let finish!: () => void;
  const pendingSignup = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(
    async (url) => {
      if (url.endsWith('/auth/me')) return { ok: false, status: 401 };
      if (url.endsWith('/auth/register')) {
        await pendingSignup;
        return {
          ok: true,
          status: 201,
          json: async () => ({ csrfToken: 'new-account-csrf', user }),
        };
      }
      return { ok: true, json: async () => ({ items: [], cursor: null }) };
    },
  );
  stubFetch('fetch', fetch);
  render(
    <Account compactEntry initialRegister onAuthenticated={authenticated} />,
  );
  fireEvent.change(await screen.findByLabelText('Кто вы?'), {
    target: { value: 'buyer' },
  });
  fireEvent.change(screen.getByLabelText('Имя'), {
    target: { value: user.display_name },
  });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'anna@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'fixture-password' },
  });
  checkRequiredSignupDocuments();

  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Зарегистрироваться',
  });
  const form = submit.form!;
  fireEvent.click(submit);
  const busy = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Регистрируем…',
  });
  expect(busy.disabled).toBe(true);
  expect(busy.querySelector('svg')).toBeTruthy();
  expect(form.getAttribute('aria-busy')).toBe('true');
  expect(authenticated).not.toHaveBeenCalled();
  fireEvent.click(busy);
  fireEvent.submit(form);

  const registerRequests = () =>
    fetch.mock.calls.filter(([url]) => url === '/api/v1/auth/register');
  await waitFor(() => expect(registerRequests()).toHaveLength(1));
  const request = registerRequests()[0]?.[1];
  expect(request?.method).toBe('POST');
  expect(JSON.parse(String(request?.body))).toMatchObject({
    email: 'anna@example.test',
    displayName: 'Анна',
    password: 'fixture-password',
    role: 'buyer',
    acceptance: {
      termsAccepted: true,
      privacyAcknowledged: true,
      listingRulesAccepted: true,
    },
  });

  await act(async () => finish());
  expect(authenticated).toHaveBeenCalledExactlyOnceWith(user, true);
  expect(sessionStorage.getItem('raui_csrf')).toBe('new-account-csrf');
  expect(registerRequests()).toHaveLength(1);
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/login'))).toBe(
    false,
  );
});

test('registers a confirmed social profile without asking for a password', async () => {
  const authenticated = vi.fn();
  const user = { id: 'social-buyer', display_name: 'Анна', role: 'buyer' };
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(
    async (url) => {
      if (url.endsWith('/auth/me')) return { ok: false, status: 401 };
      if (url.endsWith('/auth/social/profile')) {
        return {
          ok: true,
          json: async () => ({
            profile: {
              provider: 'vk',
              givenName: 'Анна',
              familyName: 'Иванова',
              displayName: 'Анна Иванова',
              avatarPath: null,
              linked: false,
              suggestedEmail: 'anna@example.test',
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ csrfToken: 'social-account-csrf', user }),
      };
    },
  );
  stubFetch('fetch', fetch);
  render(
    <Account
      initialRegister
      socialStatus="profile-ready"
      onAuthenticated={authenticated}
    />,
  );
  await screen.findByText('Профиль ВКонтакте подтверждён');
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  fireEvent.change(screen.getByLabelText('Кто вы?'), {
    target: { value: 'buyer' },
  });
  checkRequiredSignupDocuments();
  fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));

  await waitFor(() =>
    expect(authenticated).toHaveBeenCalledExactlyOnceWith(user, true),
  );
  const request = fetch.mock.calls.find(
    ([url]) => url === '/api/v1/auth/social/register',
  )?.[1];
  const body = JSON.parse(String(request?.body));
  expect(body).toMatchObject({
    email: 'anna@example.test',
    displayName: 'Анна',
    familyName: 'Иванова',
    role: 'buyer',
  });
  expect(body).not.toHaveProperty('password');
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/login'))).toBe(
    false,
  );
});

function stubFetch(
  name: string,
  implementation: (input: string, init?: RequestInit) => Promise<unknown>,
) {
  vi.stubGlobal(name, (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/v1/auth/csrf'
      ? Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ csrfToken: 'test-session-csrf' }),
        } as Response)
      : implementation(String(input), init),
  );
}
afterEach(() => {
  cleanup();
  vi.mocked(recordStatisticsGoal).mockClear();
  profileCallbacks.expire = undefined;
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test.each(['offline', 'unavailable'])(
  'session check can recover after %s without prompting a signed-in user to register',
  async (failure) => {
    let attempts = 0;
    stubFetch('fetch', async (url) => {
      if (url.endsWith('/auth/me')) {
        if (++attempts === 1) {
          if (failure === 'offline') throw new TypeError('Failed to fetch');
          return { ok: false, status: 503, json: async () => ({}) };
        }
        return {
          ok: true,
          json: async () => ({
            id: 'buyer-1',
            role: 'buyer',
            display_name: 'Покупатель',
          }),
        };
      }
      return {
        ok: true,
        json: async () =>
          url.endsWith('/organizations') ? [] : { items: [], cursor: null },
      };
    });
    render(<Account compactEntry />);
    const retry = await screen.findByRole('button', {
      name: 'Повторить проверку аккаунта',
    });
    expect(screen.queryByRole('button', { name: 'Регистрация' })).toBeNull();
    fireEvent.click(retry);
    await screen.findByRole('heading', { name: 'Кабинет покупателя' });
    expect(attempts).toBe(2);
  },
);

test('a staff member can open the single assigned review queue from their ordinary cabinet', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? {
            id: 'staff-member',
            role: 'buyer',
            display_name: 'Сотрудник',
            staffReadPermissions: ['registration.read'],
          }
        : url.endsWith('/organizations')
          ? []
          : { items: [], cursor: null },
  }));
  render(<Account />);
  const navigation = within(
    await screen.findByRole('navigation', { name: 'Разделы сотрудника' }),
  );
  expect(
    navigation
      .getByRole('link', { name: 'Проверка регистраций' })
      .getAttribute('href'),
  ).toBe('/admin/registration-approvals');
  expect(navigation.getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByRole('link', { name: 'Права сотрудников' })).toBeNull();
});

test.each(['approved', 'pending', 'rejected'] as const)(
  'buyer organization invitations respect %s account access',
  async (state) => {
    const requested: string[] = [];
    const inboxPath = '/api/v1/me/organization-invitations';
    stubFetch('fetch', async (url) => {
      requested.push(url);
      return {
        ok: true,
        json: async () =>
          url.endsWith('/auth/me')
            ? {
                id: 'buyer-invitation-code',
                role: 'buyer',
                display_name: 'Покупатель',
                registration_approval_state: state,
              }
            : { items: [], nextCursor: null },
      };
    });
    render(<Account deskPage="organizations" />);

    await screen.findByRole('heading', { name: 'Мои организации', level: 1 });
    const link = screen.queryByRole('link', { name: 'Мои организации' });
    if (state === 'approved') {
      expect(link?.getAttribute('href')).toBe('/account?section=organizations');
      const inbox = within(
        screen.getByRole('region', { name: 'Приглашения в организации' }),
      );
      await inbox.findByText('Ожидающих приглашений нет.');
      fireEvent.click(
        screen.getByText('Мой код для приглашения в организацию'),
      );
      expect(screen.getByLabelText('Ваш код для приглашения')).toHaveProperty(
        'value',
        'buyer-invitation-code',
      );
    } else {
      expect(link).toBeNull();
      expect(
        screen.queryByText('Мой код для приглашения в организацию'),
      ).toBeNull();
      expect(
        screen.queryByRole('region', { name: 'Приглашения в организации' }),
      ).toBeNull();
    }
    expect(requested.includes(inboxPath)).toBe(state === 'approved');
    expect(
      screen.queryByRole('region', { name: 'Исходящие приглашения' }),
    ).toBeNull();
  },
);

test('opens the profile directly for contact settings and allows returning to the ordinary cabinet', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? {
            display_name: 'Агент',
            role: 'agent',
            registration_approval_state: 'approved',
          }
        : { items: [], cursor: null },
  }));
  render(<Account initialContacts />);
  expect(
    await screen.findByRole('button', { name: 'Обновить профиль' }),
  ).toBeTruthy();
  expect(
    within(
      screen.getByRole('navigation', { name: 'Разделы кабинета партнёра' }),
    )
      .getByRole('link', { name: 'Главная' })
      .getAttribute('href'),
  ).toBe('/account');
});

test('opens the requested messages tab for a signed-in visitor', async () => {
  const fetch = vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? { display_name: 'Агент', role: 'agent' }
        : { items: [], cursor: null },
  }));
  stubFetch('fetch', fetch);
  render(<Account initialTab="messages" />);
  const tab = await screen.findByRole('link', { name: 'Сообщения' });
  expect(tab.getAttribute('aria-current')).toBe('page');
  await waitFor(() => {
    expect(
      fetch.mock.calls.some(([url]) => url.endsWith('/account/threads')),
    ).toBe(true);
  });
});

test('submits a user ID as the password login identifier', async () => {
  const fetch = vi.fn(async () => ({ ok: false, status: 401 }));
  stubFetch('fetch', fetch);
  render(<Account />);
  await screen.findByLabelText('Пароль');
  fireEvent.click(screen.getByRole('button', { name: 'Войти по ID' }));
  fireEvent.change(screen.getByLabelText('ID пользователя'), {
    target: { value: '303' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'synthetic-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Войти$/ }));
  await screen.findByRole('alert');
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/auth/login',
    expect.objectContaining({
      body: JSON.stringify({
        publicId: '303',
        password: 'synthetic-password',
        transport: 'cookie',
      }),
    }),
  );
});

test.each([
  ['Email', 'agent@example.test', 'адрес почты'],
  ['ID пользователя', '303', 'ID пользователя'],
])(
  'explains a rejected %s login inside the form and clears it when corrected',
  async (label, identifier, hint) => {
    stubFetch('fetch', async () => ({ ok: false, status: 401 }));
    render(<Account />);
    const password = await screen.findByLabelText<HTMLInputElement>('Пароль');
    if (label === 'ID пользователя')
      fireEvent.click(screen.getByRole('button', { name: 'Войти по ID' }));
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: identifier },
    });
    fireEvent.change(password, { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /^Войти$/ }));
    const alert = await screen.findByRole('alert');
    expect(password.form?.contains(alert)).toBe(true);
    expect(document.activeElement).toBe(alert);
    expect(alert.textContent).toContain('Проверьте ' + hint + ' и пароль');
    expect(password.getAttribute('aria-describedby')).toBe(alert.id);
    expect(password.minLength).toBeLessThanOrEqual(1);
    fireEvent.change(password, { target: { value: 'corrected' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация' }));
    expect(screen.getByLabelText<HTMLInputElement>('Пароль').minLength).toBe(8);
  },
);

test('shows that a password is being checked and allows another attempt after a refusal', async () => {
  let finish!: () => void;
  stubFetch('fetch', async (url) => {
    if (url.endsWith('/auth/login'))
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    return { ok: false, status: 401 };
  });
  render(<Account />);
  fireEvent.change(await screen.findByLabelText('Email'), {
    target: { value: 'agent@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'fixture-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Войти$/ }));
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Проверяем данные…' })
      .disabled,
  ).toBe(true);
  await act(async () => finish());
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: /^Войти$/,
    }).disabled,
  ).toBe(false);
});

test('both recovery channels lead to code entry while the password fallback stays available', async () => {
  const fetch = vi.fn(async () => ({ ok: false, status: 401 }));
  stubFetch('fetch', fetch);
  render(
    <Account smsAvailable emailAvailable resetLinkAvailable recoverAccess />,
  );
  await screen.findByRole('heading', { name: 'Восстановить доступ' });
  expect(
    screen
      .getByRole('link', { name: 'Получить ссылку на почту' })
      .getAttribute('href'),
  ).toBe('/account/forgot-password?mode=password');
  fireEvent.click(screen.getByRole('button', { name: 'На телефон' }));
  expect(screen.getByLabelText('Мобильный телефон')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Другой способ' }));
  fireEvent.click(screen.getByRole('button', { name: 'На почту' }));
  expect(screen.getByLabelText('Email')).toBeTruthy();
  expect(screen.queryByText('Роль при регистрации')).toBeNull();
  expect(fetch.mock.calls).toHaveLength(1);
});

test('SMS registration opens the pending cabinet after completing the profile', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/me')) return { ok: false, status: 401 };
    if (url.endsWith('/listings?limit=3'))
      return { ok: true, json: async () => [] };
    let value: unknown;
    if (url.endsWith('/auth/phone-sign-in'))
      value = { challengeId: 'sms-challenge', delivery: 'accepted' };
    if (url.endsWith('/auth/phone-sign-in/confirm'))
      value = { kind: 'signup', signupToken: 'sms-signup-proof' };
    if (url.endsWith('/auth/phone-sign-in/register'))
      value = {
        csrfToken: 'sms-csrf',
        user: {
          id: 'sms-owner',
          display_name: 'SMS Owner',
          role: 'owner',
          registration_approval_state: 'pending',
        },
      };
    return { ok: true, status: 201, json: async () => value };
  });
  stubFetch('fetch', fetch);
  render(<Account smsAvailable />);
  const phone = await screen.findByLabelText('Мобильный телефон');
  fireEvent.change(phone, { target: { value: '8 (999) 123-45-67' } });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  fireEvent.change(await screen.findByLabelText('Код подтверждения'), {
    target: { value: '012345' },
  });
  fireEvent.change(await screen.findByLabelText('Кто вы?'), {
    target: { value: 'owner' },
  });
  fireEvent.change(screen.getByLabelText('Имя'), {
    target: { value: 'SMS Owner' },
  });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'sms@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'synthetic-password' },
  });
  checkRequiredSignupDocuments();
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }));
  const cabinet = await screen.findByRole('heading', {
    name: 'Кабинет собственника',
  });
  expect(document.activeElement).toBe(cabinet);
  expect(sessionStorage.getItem('raui_csrf')).toBe('sms-csrf');
  await waitFor(() =>
    expect(
      fetch.mock.calls.some(([path]) => path === '/api/v1/listings?limit=3'),
    ).toBe(true),
  );
  const paths = fetch.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path.startsWith('/api/v1/auth/'))).toEqual([
    '/api/v1/auth/me',
    '/api/v1/auth/phone-sign-in',
    '/api/v1/auth/phone-sign-in/confirm',
    '/api/v1/auth/phone-sign-in/register',
  ]);
  expect(paths.filter((path) => !path.startsWith('/api/v1/auth/'))).toEqual([
    '/api/v1/listings?limit=3',
  ]);
});

test('shows and hides the password without submitting and masks it on mode change', async () => {
  const fetch = vi.fn(async () => ({ ok: false, status: 401 }));
  vi.stubGlobal('fetch', fetch);
  render(<Account />);
  const field = (await screen.findByLabelText('Пароль')) as HTMLInputElement;
  fireEvent.change(field, { target: { value: 'synthetic-password' } });
  expect(field.type).toBe('password');
  const requests = fetch.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }));
  expect(field.type).toBe('text');
  expect(field.value).toBe('synthetic-password');
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть пароль' }));
  expect(field.type).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }));
  fireEvent.click(screen.getByRole('button', { name: 'Регистрация' }));
  expect((screen.getByLabelText('Пароль') as HTMLInputElement).type).toBe(
    'password',
  );
  expect(fetch.mock.calls).toHaveLength(requests);
});

for (const delayed of [false, true]) {
  test(`Account isolates private state across identities${delayed ? ' with an outstanding response' : ''}`, async () => {
    let identity = 'A';
    let release: (() => void) | undefined;
    const privateMessage = 'Private message belonging only to A';
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Identity A' };
        else if (url.endsWith('/auth/logout')) identity = '';
        else if (url.endsWith('/auth/login')) {
          identity = 'B';
          value = {
            csrfToken: 'synthetic-csrf-B',
            user: { display_name: 'Identity B' },
          };
        } else if (url.endsWith('/account/threads') && identity === 'A') {
          value = {
            items: [{ id: 'thread-a', listing_id: 'listing-a' }],
            cursor: null,
          };
        } else if (url.endsWith('/thread-a/messages')) {
          value = {
            items: [
              {
                id: 'message-a',
                body: privateMessage,
                created_at: '2026-10-05T00:00:00Z',
              },
            ],
            cursor: null,
          };
          if (delayed)
            await new Promise<void>((done) => {
              release = done;
            });
        }
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Identity A');
    fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Открыть переписку',
      }),
    );
    if (delayed) await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    else await screen.findByText(privateMessage, { exact: false });
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    await screen.findByRole('heading', { name: 'Войти в аккаунт' });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'b@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'synthetic-long-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }));
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await screen.findByText('Identity B');
    if (delayed)
      await act(async () => {
        release!();
      });
    fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
    await screen.findByText('Напишите продавцу на странице объявления.');
    expect(screen.queryByText(privateMessage, { exact: false })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Переписка' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    expect(
      (await screen.findByLabelText<HTMLInputElement>('Пароль')).type,
    ).toBe('password');
  });
}

test('favorites distinguish loading and failure from a confirmed empty list and can retry', async () => {
  // Compile the lazy cabinet before timing collection loading in isolation.
  await import('./account-cabinet');
  let rejectFirst!: (error: Error) => void;
  let attempts = 0;
  stubFetch('fetch', async (url) => {
    if (url.endsWith('/collections/favorite') && ++attempts === 1)
      return new Promise((_, reject) => {
        rejectFirst = reject;
      });
    return {
      ok: true,
      json: async () =>
        url.endsWith('/auth/me')
          ? { display_name: 'Покупатель', role: 'buyer' }
          : url.endsWith('/organizations')
            ? []
            : { items: [], cursor: null },
    };
  });
  render(<Account />);
  await screen.findByRole('heading', { name: 'Кабинет покупателя' });
  const empty = 'Сохраняйте объявления, чтобы вернуться к ним позже.';
  await waitFor(() => expect(rejectFirst).toBeTypeOf('function'));
  expect(screen.queryByText(empty)).toBeNull();
  expect(screen.getByText('Загружаем раздел…')).toBeTruthy();
  await act(async () => rejectFirst(new TypeError('Failed to fetch')));
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /Проверьте подключение/,
  );
  expect(screen.queryByText(empty)).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку раздела' }),
  );
  await screen.findByText(empty);
  expect(
    screen
      .getByRole('link', { name: 'Перейти к поиску объявлений' })
      .getAttribute('href'),
  ).toBe('/search');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(attempts).toBe(2);
});

test('retrying the next cabinet page keeps saved cards and uses the same cursor', async () => {
  const pages: string[] = [];
  const listing = (id: string) => ({
    id,
    title: 'Квартира ' + id,
    media: [],
    attributes: {},
    price: 100,
    address: 'Адрес',
  });
  let allowNext!: () => void;
  stubFetch('fetch', async (url) => {
    let value: unknown = { items: [], cursor: null };
    if (url.endsWith('/auth/me'))
      value = { display_name: 'Покупатель', role: 'buyer' };
    if (url.endsWith('/organizations')) value = [];
    if (url.includes('/collections/favorite')) {
      pages.push(url);
      if (pages.length === 2) throw new TypeError('Failed to fetch');
      if (pages.length === 3)
        await new Promise<void>((resolve) => {
          allowNext = resolve;
        });
      value = {
        items: [listing(pages.length === 1 ? 'А' : 'Б')],
        cursor: pages.length === 1 ? 'next-page' : null,
      };
    }
    return { ok: true, json: async () => value };
  });
  render(<Account />);
  await screen.findByRole('link', { name: 'Квартира А' });
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('link', { name: 'Квартира А' })).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку раздела' }),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Показать ещё' })
      .disabled,
  ).toBe(true);
  await act(async () => allowNext());
  await screen.findByRole('link', { name: 'Квартира Б' });
  expect(screen.getAllByRole('link', { name: 'Квартира А' })).toHaveLength(1);
  expect(pages.slice(1)).toEqual(
    Array(2).fill('/api/v1/account/collections/favorite?after=next-page'),
  );
  expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
});

test('a delayed error in favorites never appears in subscriptions', async () => {
  let rejectFavorites!: (error: Error) => void;
  stubFetch('fetch', async (url) => {
    if (url.endsWith('/collections/favorite'))
      return new Promise((_, reject) => {
        rejectFavorites = reject;
      });
    const body = url.endsWith('/auth/me')
      ? { display_name: 'Покупатель', role: 'buyer' }
      : url.endsWith('/listing-subscriptions') || url.endsWith('/organizations')
        ? []
        : { items: [], cursor: null };
    return { ok: true, json: async () => body };
  });
  render(<Account />);
  const subscriptions = await screen.findByRole('button', { name: 'Подписки' });
  await waitFor(() => expect(rejectFavorites).toBeTypeOf('function'));
  fireEvent.click(subscriptions);
  await screen.findByText(/Подписок пока нет/);
  await act(async () => rejectFavorites(new TypeError('Failed to fetch')));
  expect(
    screen.queryByText(/Failed to fetch|Проверьте подключение/),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Повторить загрузку раздела' }),
  ).toBeNull();
});

test('Late favorites response cannot replace selected comparison cards or pagination', async () => {
  let release: (() => void) | undefined;
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
      else if (url.includes('/account/collections/')) {
        const favorite = url.endsWith('/favorite');
        value = {
          items: [
            {
              id: favorite ? 'favorite-only' : 'compare-only',
              title: favorite ? 'Favorite listing' : 'Comparison listing',
              media: [],
              attributes: {},
              price: 100,
              address: 'Fixture address',
            },
          ],
          cursor: favorite ? 'stale-favorite-cursor' : null,
        };
        if (favorite)
          await new Promise<void>((done) => {
            release = done;
          });
      }
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account />);
  await screen.findByText('Buyer');
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: 'Сравнение' }));
  await screen.findByRole('link', { name: 'Comparison listing' });
  await act(async () => {
    release!();
  });
  expect(screen.getByRole('link', { name: 'Comparison listing' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Favorite listing' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
});

for (const mutation of ['favorite-delete', 'saved-rename', 'saved-delete']) {
  test(`Late ${mutation} cannot supersede a comparison request`, async () => {
    let finishMutation: (() => void) | undefined;
    let finishComparison: (() => void) | undefined;
    const card = {
      id: 'favorite-only',
      title: 'Favorite listing',
      media: [],
      attributes: {},
      price: 100,
      address: 'Fixture address',
    };
    stubFetch(
      'fetch',
      vi.fn(async (url: string, options?: { method?: string }) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
        else if (options?.method === 'DELETE' || options?.method === 'PATCH')
          await new Promise<void>((done) => {
            finishMutation = done;
          });
        else if (url.endsWith('/collections/favorite'))
          value = { items: [card], cursor: null };
        else if (url.endsWith('/saved-searches'))
          value = {
            items: [{ id: 'saved-one', name: 'Saved fixture', definition: {} }],
            cursor: null,
          };
        else if (url.endsWith('/collections/compare')) {
          value = {
            items: [
              { ...card, id: 'compare-only', title: 'Comparison listing' },
            ],
            cursor: null,
          };
          await new Promise<void>((done) => {
            finishComparison = done;
          });
        }
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByRole('link', { name: 'Favorite listing' });
    if (mutation.startsWith('saved')) {
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранённые поиски' }),
      );
      await screen.findByText('Saved fixture');
    }
    fireEvent.click(
      screen.getByRole('button', {
        name:
          mutation === 'favorite-delete'
            ? 'Удалить'
            : mutation === 'saved-rename'
              ? 'Переименовать'
              : 'Удалить поиск',
      }),
    );
    await vi.waitFor(() => expect(finishMutation).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: 'Сравнение' }));
    await vi.waitFor(() => expect(finishComparison).toBeTypeOf('function'));
    if (mutation === 'favorite-delete') {
      await act(async () => {
        finishComparison!();
      });
      await act(async () => {
        finishMutation!();
      });
    } else {
      await act(async () => {
        finishMutation!();
      });
      await act(async () => {
        finishComparison!();
      });
    }
    expect(
      screen.getByRole('link', { name: 'Comparison listing' }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Favorite listing' })).toBeNull();
  });
}

test('opening messages before the initial effect keeps the selected tab and its data', async () => {
  const { default: Cabinet } = await import('./account-cabinet');
  const reads: string[] = [];
  stubFetch('fetch', async (url) => {
    reads.push(url);
    const items = url.endsWith('/account/threads')
      ? [{ id: 'early-thread', listing_id: 'a' }]
      : [];
    return {
      ok: true,
      json: async () =>
        url.endsWith('/organizations') ? [] : { items, cursor: null },
    };
  });
  function FastNavigation() {
    useLayoutEffect(() => {
      screen.getByRole('button', { name: 'Сообщения' }).click();
    }, []);
    return (
      <Cabinet
        user={{
          id: 'buyer',
          role: 'buyer',
          display_name: 'Покупатель',
          public_id: '10',
        }}
        onProfileChange={vi.fn()}
        onSessionEnd={vi.fn()}
        newWorkspace={false}
        initialNotice=""
        emailDelivery={undefined}
        focusOnOpen={false}
        socialProfile={null}
        initialTab="favorite"
        initialIncoming={false}
        initialThread=""
        initialContacts={false}
        continueListing={false}
        recoverAccess={false}
        messagesOnly={false}
        deskPage="activity"
        agentSection={undefined}
        smsAvailable={false}
        emailAvailable={false}
        resetLinkAvailable={false}
      />
    );
  }
  render(<FastNavigation />);
  expect(reads.some((url) => url.endsWith('/collections/favorite'))).toBe(
    false,
  );
  expect(
    await screen.findByRole('button', { name: 'Открыть переписку' }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: 'Сообщения' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
});

for (const delayed of ['open', 'page', 'send']) {
  test(`Late thread A ${delayed} preserves thread B messages, cursor and draft`, async () => {
    let release: (() => void) | undefined;
    stubFetch(
      'fetch',
      vi.fn(async (url: string, options?: { method?: string }) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
        else if (url.endsWith('/account/threads'))
          value = {
            items: [
              { id: 'thread-a', listing_id: 'a' },
              { id: 'thread-b', listing_id: 'b' },
            ],
            cursor: null,
          };
        else if (url.includes('/thread-a/messages')) {
          value = {
            items: [
              {
                id: url.includes('?') ? 'older-a' : 'message-a',
                body: url.includes('?') ? 'Older A' : 'Thread A message',
                created_at: '2026-10-06T00:00:00Z',
              },
            ],
            cursor: 'page-a',
          };
          if (
            delayed === 'open' ||
            (delayed === 'page' && url.includes('?')) ||
            (delayed === 'send' && options?.method === 'POST')
          )
            await new Promise<void>((done) => {
              release = done;
            });
        } else if (url.includes('/thread-b/messages'))
          value = {
            items: [
              {
                id: 'message-b',
                body: 'Thread B message',
                created_at: '2026-10-06T00:00:00Z',
              },
            ],
            cursor: null,
          };
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Buyer');
    fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
    const buttons = await screen.findAllByRole('button', {
      name: 'Открыть переписку',
    });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]!);
    if (delayed !== 'open') {
      await screen.findByText('Thread A message', { exact: false });
      if (delayed === 'page')
        fireEvent.click(
          screen.getByRole('button', { name: 'Предыдущие сообщения' }),
        );
      else {
        fireEvent.change(screen.getByLabelText('Ответ'), {
          target: { value: 'A reply' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
      }
    }
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    fireEvent.click(buttons[1]!);
    await screen.findByText('Thread B message', { exact: false });
    expect((screen.getByLabelText('Ответ') as HTMLTextAreaElement).value).toBe(
      '',
    );
    fireEvent.change(screen.getByLabelText('Ответ'), {
      target: { value: 'B unsent draft' },
    });
    await act(async () => {
      release!();
    });
    expect(screen.getByText('Thread B message', { exact: false })).toBeTruthy();
    expect(screen.queryByText('Older A', { exact: false })).toBeNull();
    expect(screen.queryByText('Thread A message', { exact: false })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Предыдущие сообщения' }),
    ).toBeNull();
    expect((screen.getByLabelText('Ответ') as HTMLTextAreaElement).value).toBe(
      'B unsent draft',
    );
  });
}

for (const delay of ['read', 'threads', 'none']) {
  test(`Notification ${delay} completion respects current navigation`, async () => {
    let release: (() => void) | undefined;
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
        else if (url.endsWith('/notifications'))
          value = {
            items: [
              {
                id: 'n-one',
                kind: 'message',
                thread_id: 'thread-a',
                read_at: null,
                created_at: '2026-10-14T00:00:00Z',
              },
            ],
            cursor: null,
          };
        else if (url.endsWith('/preferences')) value = { in_app: true };
        else if (url.endsWith('/n-one/read') && delay === 'read')
          await new Promise<void>((done) => {
            release = done;
          });
        else if (url.endsWith('/account/threads')) {
          value = {
            items: [{ id: 'thread-a', listing_id: 'a' }],
            cursor: null,
          };
          if (delay === 'threads' && !release)
            await new Promise<void>((done) => {
              release = done;
            });
        } else if (url.endsWith('/thread-a/messages'))
          value = {
            items: [
              {
                id: 'message-a',
                body: 'Notification thread message',
                created_at: '2026-10-06T00:00:00Z',
              },
            ],
            cursor: null,
          };
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Buyer');
    fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Прочитать' }));
    if (delay === 'none') {
      await screen.findByText('Notification thread message', { exact: false });
      expect(
        screen
          .getByRole('button', { name: 'Сообщения' })
          .getAttribute('aria-pressed'),
      ).toBe('true');
    } else {
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      fireEvent.click(screen.getByRole('button', { name: 'Сравнение' }));
      await act(async () => {
        release!();
      });
      expect(
        screen
          .getByRole('button', { name: 'Сравнение' })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(screen.queryByRole('region', { name: 'Переписка' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
      await screen.findByRole('button', { name: 'Открыть переписку' });
      expect(
        screen.queryByText('Notification thread message', { exact: false }),
      ).toBeNull();
    }
  });
}

test('Successful send refreshes the selected thread and clears its submitted draft', async () => {
  let sent = false;
  stubFetch(
    'fetch',
    vi.fn(async (url: string, options?: { method?: string }) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
      else if (url.endsWith('/account/threads'))
        value = { items: [{ id: 'thread-a', listing_id: 'a' }], cursor: null };
      else if (url.endsWith('/thread-a/messages')) {
        if (options?.method === 'POST') sent = true;
        value = {
          items: [
            {
              id: 'message-a',
              body: sent ? 'Updated message' : 'Initial message',
              created_at: '2026-10-06T00:00:00Z',
            },
          ],
          cursor: null,
        };
      }
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account />);
  await screen.findByText('Buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Открыть переписку' }),
  );
  await screen.findByText('Initial message', { exact: false });
  fireEvent.change(screen.getByLabelText('Ответ'), {
    target: { value: 'A reply' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
  await screen.findByText('Updated message', { exact: false });
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith('message_sent');
  expect((screen.getByLabelText('Ответ') as HTMLTextAreaElement).value).toBe(
    '',
  );
});

test('a reply reuses its key after transport failure and blocks duplicate submission', async () => {
  const keys: Array<string | undefined> = [];
  let release: (() => void) | undefined;
  const reply = {
    id: 'message-b',
    thread_id: 'thread-a',
    sender_id: 'buyer',
    body: 'Встретимся завтра',
    created_at: '2026-10-06T00:01:00Z',
  };
  let messageReads = 0;
  stubFetch(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me'))
        value = { id: 'buyer', display_name: 'Покупатель' };
      else if (url.endsWith('/account/threads'))
        value = { items: [{ id: 'thread-a', listing_id: 'a' }], cursor: null };
      else if (
        url.endsWith('/thread-a/messages') &&
        options?.method === 'POST'
      ) {
        keys.push(
          new Headers(options.headers).get('Idempotency-Key') ?? undefined,
        );
        if (keys.length === 1) {
          await new Promise<void>((done) => {
            release = done;
          });
          throw new TypeError('Network failure');
        }
        value = reply;
      } else if (url.endsWith('/thread-a/messages') && ++messageReads > 1) {
        throw new TypeError('Network failure');
      }
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account initialTab="messages" />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Открыть переписку' }),
  );
  const input = (await screen.findByLabelText('Ответ')) as HTMLTextAreaElement;
  const form = input.closest('form')!;
  fireEvent.change(input, { target: { value: reply.body } });
  fireEvent.submit(form);
  fireEvent.submit(form);
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  expect(keys).toEqual([expect.any(String)]);
  await act(async () => release!());
  await screen.findByRole('button', { name: 'Отправить' });
  expect(input.value).toBe(reply.body);
  fireEvent.submit(form);
  await screen.findByText(reply.body, { exact: false });
  expect(input.value).toBe('');
  expect(keys).toEqual([keys[0], keys[0]]);
});

test('a message notification remains unread when its conversation fails to load', async () => {
  const markRead = vi.fn();
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Покупатель' };
      else if (url.endsWith('/account/notifications'))
        value = {
          items: [
            {
              id: 'notice-1',
              kind: 'message',
              thread_id: 'thread-a',
              read_at: null,
            },
          ],
          cursor: null,
        };
      else if (url.endsWith('/preferences')) value = { in_app: true };
      else if (url.endsWith('/thread-a/messages'))
        throw new TypeError('Network failure');
      else if (url.endsWith('/notice-1/read')) markRead();
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account initialTab="notifications" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Прочитать' }));
  await screen.findByText(/Не удалось загрузить переписку/);
  expect(markRead).not.toHaveBeenCalled();
});

test('Selected thread pagination appends older messages and consumes its cursor', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
      else if (url.endsWith('/account/threads'))
        value = { items: [{ id: 'thread-a', listing_id: 'a' }], cursor: null };
      else if (url.includes('/thread-a/messages'))
        value = {
          items: [
            {
              id: url.includes('?') ? 'older-a' : 'current-a',
              body: url.includes('?') ? 'Older message' : 'Current message',
              created_at: '2026-10-06T00:00:00Z',
            },
          ],
          cursor: url.includes('?') ? null : 'page-a',
        };
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account />);
  await screen.findByText('Buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Сообщения' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Открыть переписку' }),
  );
  await screen.findByText('Current message', { exact: false });
  fireEvent.click(screen.getByRole('button', { name: 'Предыдущие сообщения' }));
  await screen.findByText('Older message', { exact: false });
  expect(screen.getByText('Current message', { exact: false })).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Предыдущие сообщения' }),
  ).toBeNull();
});

test('Account displays its permanent ID without rounding large numeric identifiers', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.endsWith('/auth/me')
          ? {
              display_name: 'Buyer',
              public_id: '9007199254740993',
              role: 'buyer',
              email_verified_at: 'now',
              phone_verified_at: 'now',
            }
          : { items: [], cursor: null },
    })),
  );
  render(<Account deskPage="contact" />);
  expect(await screen.findByText('ID аккаунта: 9007199254740993')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Мои объявления' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Мои объявления' })).toBeNull();
});

test.each([
  { role: 'agent', heading: 'Кабинет риелтора', canCreateAgency: false },
  { role: 'agency', heading: 'Кабинет агентства', canCreateAgency: true },
])(
  'Account opens the correct cabinet for $role',
  async ({ role, heading, canCreateAgency }) => {
    stubFetch('fetch', async (url) => ({
      ok: true,
      status: 200,
      json: async () => {
        if (url.endsWith('/auth/me'))
          return { id: '17', role, display_name: 'Seller', public_id: '17' };
        if (url.endsWith('/organizations')) return [];
        return { items: [], cursor: null };
      },
    }));
    render(<Account />);

    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
    if (role === 'agency') {
      expect(
        screen
          .getByRole('link', { name: 'Мои объявления' })
          .getAttribute('href'),
      ).toBe('/account/listings');
      expect(screen.getByRole('region', { name: 'Агентства' })).toBeTruthy();
    } else {
      expect(
        screen.getByRole('link', { name: 'Моя карточка' }).getAttribute('href'),
      ).toBe('/account?section=card');
      expect(
        await screen.findByRole('region', { name: 'Моя карточка' }),
      ).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Агентства' })).toBeNull();
    }
    expect(
      Boolean(screen.queryByRole('button', { name: 'Создать агентство' })),
    ).toBe(canCreateAgency);
  },
);

test('secondary agent destinations are discoverable without rendering professional forms on the overview', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () => {
      if (url.endsWith('/auth/me'))
        return { id: 'agent', role: 'agent', display_name: 'Агент' };
      if (url.endsWith('/organizations') || url.endsWith('/links')) return [];
      if (url.includes('professional-profile')) return { profile: null };
      return { items: [], cursor: null };
    },
  }));
  render(<Account agentSection="work" />);
  const nav = await screen.findByRole('navigation', {
    name: 'Разделы кабинета партнёра',
  });
  expect(
    screen.getByRole('heading', { level: 1, name: 'Кабинет риелтора' }),
  ).toBeTruthy();
  expect(
    within(nav)
      .getByRole('link', { name: 'Мои объявления' })
      .getAttribute('href'),
  ).toBe('/account/listings');
  expect(
    within(nav).getByRole('link', { name: 'Мои клиенты' }).getAttribute('href'),
  ).toBe('/account?section=clients');
  expect(
    within(nav)
      .getByRole('link', { name: 'XML-выгрузки' })
      .getAttribute('href'),
  ).toBe('/account?section=feeds');
  expect(
    within(nav)
      .getByRole('link', { name: 'Мои организации' })
      .getAttribute('href'),
  ).toBe('/account?section=organizations');
  expect(screen.queryByText('Публичный профиль агента')).toBeNull();
});

test('the agent client section shows the listing and opens its existing conversation', async () => {
  const thread = '10000000-0000-4000-8000-000000000001';
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () => {
      if (url.endsWith('/auth/me'))
        return { id: 'agent', role: 'agent', display_name: 'Риелтор' };
      if (url.endsWith('/account/clients/work'))
        return {
          items: [
            {
              id: 'enquiry',
              profile_id: 'buyer',
              display_name: 'Клиент',
              version: 1,
              status: 'new',
              listing_id: 'listing',
              listing_title: 'Тестовая квартира',
              address: null,
              deal_type: 'sale',
              thread_id: thread,
            },
          ],
          cursor: null,
        };
      return { items: [], cursor: null };
    },
  }));
  render(<Account agentSection="clients" />);
  expect(await screen.findByText('Тестовая квартира')).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Открыть переписку' })
      .getAttribute('href'),
  ).toBe('/account?tab=messages&thread=' + thread);
  expect(
    screen
      .getByRole('link', { name: 'Мои клиенты' })
      .getAttribute('aria-current'),
  ).toBe('page');
});

test('an agent sees organization membership separately and keeps edits in their own card while opening field groups', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    status: 200,
    json: async () => {
      if (url.endsWith('/auth/me'))
        return {
          id: 'agent-one',
          public_id: '107',
          role: 'agent',
          display_name: 'Тестовый агент',
          registration_approval_state: 'approved',
          email_verified_at: '2026-10-01',
          phone_verified_at: '2026-10-01',
        };
      if (url.endsWith('/organizations'))
        return [
          {
            id: 'agency-one',
            name: 'Тестовое агентство',
            kind: 'agency',
            active: true,
            membership_role: 'admin',
            membership_active: true,
          },
        ];
      if (url.includes('/search/professional-profile'))
        return { profile: null };
      if (url.endsWith('/summary')) return { total: 0, sale: 0, rent: 0 };
      if (
        url.endsWith('/members') ||
        url.endsWith('/listing-subscriptions') ||
        url.endsWith('/links')
      )
        return [];
      return { items: [], cursor: null };
    },
  }));
  const before = render(<Account agentSection="organizations" />);
  const personal = 'Публичный профиль агента';
  const agency = 'Публичный профиль агентства';
  await screen.findByRole('option', { name: 'Тестовое агентство' });
  expect(screen.queryByText(agency)).toBeNull();
  expect(screen.queryByText(personal)).toBeNull();
  before.unmount();
  render(<Account agentSection="card" />);
  await screen.findByText(personal);
  expect(screen.getAllByText(personal)).toHaveLength(1);
  const summary = screen.getByText(personal);
  const profile = within(summary.closest('details')!);
  const name = await profile.findByRole('textbox', {
    name: 'Имя',
  });
  const surname = profile.getByRole('textbox', {
    name: 'Фамилия (необязательно)',
  });
  fireEvent.change(name, { target: { value: 'Анна' } });
  fireEvent.change(surname, { target: { value: 'Смирнова' } });
  fireEvent.click(screen.getByText('Регионы работы', { selector: 'summary' }));
  expect(screen.getAllByText(personal)).toHaveLength(1);
  expect(screen.queryByText(agency)).toBeNull();
  expect(profile.getByDisplayValue('Анна')).toBe(name);
  expect(profile.getByDisplayValue('Смирнова')).toBe(surname);
});

test.each(['developer', 'owner', 'admin'])(
  'the %s cabinet keeps personal listings separate from agency publication',
  async (role) => {
    stubFetch('fetch', async (url) => ({
      ok: true,
      status: 200,
      json: async () => {
        if (url.endsWith('/auth/me'))
          return { id: 'author', role, display_name: 'Автор', public_id: '17' };
        if (url.endsWith('/organizations'))
          return [
            {
              id: 'agency-1',
              name: 'Агентство',
              kind: 'agency',
              active: true,
              membership_active: true,
              membership_role: 'member',
            },
          ];
        return url.endsWith('/members') ? [] : { items: [], cursor: null };
      },
    }));
    render(<Account deskPage="organizations" />);
    await screen.findByRole('option', { name: 'Агентство' });
    expect(
      screen.queryByRole('link', { name: 'Перейти к подаче объявления' }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Мои объявления' }).getAttribute('href'),
    ).toBe('/account/listings');
  },
);

test('a seller can page through enquiries about their listings and open the conversation for an unavailable listing', async () => {
  const requests: string[] = [];
  const owner = { id: 'agent-1', role: 'agent', display_name: 'Риелтор' };
  stubFetch('fetch', async (url) => {
    const u = new URL(url, 'https://portal.example');
    let data: unknown = { items: [], cursor: null };
    if (u.pathname.endsWith('/auth/me')) data = owner;
    if (u.pathname.endsWith('/organizations')) data = [];
    if (u.pathname.endsWith('/account/threads')) {
      requests.push(u.search);
      data = !u.searchParams.has('direction')
        ? {
            items: [
              {
                id: 'out',
                listing_id: 'outgoing',
                listing_title: 'Квартира на набережной',
                counterpart_role: 'seller',
                counterpart_name: 'Татьяна',
                last_message_at: '2026-01-01T00:00:00Z',
                last_message_preview: 'Уточните время просмотра.',
              },
            ],
            cursor: null,
          }
        : u.searchParams.has('after')
          ? {
              items: [
                {
                  id: 'hidden',
                  listing_id: 'unavailable',
                  listing_title: null,
                },
              ],
              cursor: null,
            }
          : {
              items: [
                {
                  id: 'in',
                  listing_id: 'published',
                  listing_title: 'Квартира у театра',
                  counterpart_role: 'buyer',
                  counterpart_name: 'Алексей',
                },
              ],
              cursor: 'thread-cursor',
            };
    }
    if (u.pathname.endsWith('/threads/hidden/messages'))
      data = {
        items: [
          {
            id: 'm',
            body: 'Сохранённая переписка',
            created_at: '2026-01-01T00:00:00Z',
          },
        ],
        cursor: null,
      };
    return { ok: true, json: async () => data };
  });
  render(<Account initialTab="messages" />);
  await screen.findByRole('link', { name: 'Квартира на набережной' });
  expect(screen.getByText('Татьяна', { exact: false })).toBeTruthy();
  expect(screen.getByText('Уточните время просмотра.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'По моим объявлениям' }));
  const available = await screen.findByRole('link', {
    name: 'Квартира у театра',
  });
  expect(available.getAttribute('href')).toBe('/listings/published');
  expect(screen.getByText('Алексей')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  const unavailable = await screen.findByText('Объявление недоступно');
  expect(unavailable.parentElement!.querySelector('a')).toBeNull();
  fireEvent.click(
    within(unavailable.closest('article')!).getByRole('button', {
      name: 'Открыть переписку',
    }),
  );
  expect(
    await screen.findByText('Сохранённая переписка', { exact: false }),
  ).toBeTruthy();
  const filtered = requests
    .filter((q) => new URLSearchParams(q).has('direction'))
    .map((q) => Object.fromEntries(new URLSearchParams(q)));
  expect(filtered).toEqual([
    { direction: 'incoming' },
    { direction: 'incoming', after: 'thread-cursor' },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Все переписки' }));
  await screen.findByRole('link', { name: 'Квартира на набережной' });
  expect(
    screen.queryByText('Сохранённая переписка', { exact: false }),
  ).toBeNull();
});

test('switching cabinet tabs updates its bookmark while preserving unrelated query options', async () => {
  const previous = window.location.href;
  window.history.replaceState(
    null,
    '',
    '/account?tab=messages&action=publish#agencies',
  );
  try {
    stubFetch('fetch', async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/auth/me')
          ? { id: 'buyer', role: 'buyer', display_name: 'Покупатель' }
          : url.endsWith('/organizations')
            ? []
            : { items: [], cursor: null },
    }));
    render(<Account initialTab="messages" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сохранённые поиски' }),
    );
    await screen.findByText(/нажмите «Найти», затем «Сохранить поиск»/);
    const target = new URL(window.location.href);
    expect(target.searchParams.get('tab')).toBe('saved');
    expect(target.searchParams.get('action')).toBe('publish');
    expect(target.hash).toBe('');
  } finally {
    window.history.replaceState(null, '', previous);
  }
});

test('a mixed-version server cannot label an outgoing conversation as a seller enquiry', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () => {
      if (url.endsWith('/auth/me'))
        return { id: 'owner', role: 'owner', display_name: 'Собственник' };
      if (url.endsWith('/organizations')) return [];
      if (url.includes('/account/threads'))
        return {
          items: [{ id: 'old', listing_id: 'someone-elses-listing' }],
          cursor: null,
        };
      return { items: [], cursor: null };
    },
  }));
  render(<Account initialTab="messages" />);
  await screen.findByRole('link', { name: 'Объявление' });
  fireEvent.click(screen.getByRole('button', { name: 'По моим объявлениям' }));
  await screen.findByText('Список входящих обращений временно недоступен.');
  expect(
    screen.queryByRole('button', { name: 'Открыть переписку' }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Все переписки' }));
  expect(
    await screen.findByRole('button', { name: 'Открыть переписку' }),
  ).toBeTruthy();
});

test('buyers see their conversations without seller filters', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? { id: 'buyer', role: 'buyer', display_name: 'Покупатель' }
        : url.endsWith('/organizations')
          ? []
          : { items: [], cursor: null },
  }));
  render(<Account initialTab="messages" />);
  await screen.findByText('Напишите продавцу на странице объявления.');
  expect(
    screen.queryByRole('button', { name: 'По моим объявлениям' }),
  ).toBeNull();
});

test('the listing link follows the selected agency in the cabinet', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    status: 200,
    json: async () => {
      if (url.endsWith('/auth/me'))
        return {
          id: '17',
          role: 'agency',
          display_name: 'Seller',
          public_id: '17',
        };
      if (url.endsWith('/organizations'))
        return [
          { id: 'agency-1', name: 'Город' },
          { id: 'agency-2', name: 'Квартал' },
        ].map((agency) => ({
          ...agency,
          kind: 'agency',
          active: true,
          membership_role: 'member',
          membership_active: true,
        }));
      return url.endsWith('/members') ? [] : { items: [], cursor: null };
    },
  }));
  render(<Account />);

  const link = await screen.findByRole('link', {
    name: 'Перейти к подаче объявления',
  });
  expect(link.getAttribute('href')).toBe(
    '/account/listings/new?agency=agency-1',
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Агентство' }), {
    target: { value: 'agency-2' },
  });
  expect(link.getAttribute('href')).toBe(
    '/account/listings/new?agency=agency-2',
  );
  expect(screen.queryByText('XML-выгрузки организации')).toBeNull();
});

test.each(['agency', 'developer'])(
  'a %s manager accesses the XML sources of the selected organization',
  async (role) => {
    const requests: string[] = [];
    stubFetch('fetch', async (url) => {
      requests.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => {
          if (url.endsWith('/auth/me'))
            return {
              id: 'manager',
              role,
              display_name: 'Управляющий',
              email_verified_at: 'now',
              phone_verified_at: 'now',
              public_id: '7',
            };
          if (url.endsWith('/organizations'))
            return [
              {
                id: 'org-b',
                name: 'Проект',
                kind: role,
                active: true,
                membership_role: 'admin',
                membership_active: true,
              },
            ];
          if (url.endsWith('/members') || url.endsWith('/links')) return [];
          return { items: [], cursor: null };
        },
      };
    });
    render(
      <Account deskPage={role === 'agency' ? 'company' : 'organizations'} />,
    );
    fireEvent.click(await screen.findByText('XML-выгрузки организации'));
    expect(
      await screen.findByRole('textbox', { name: 'Домклик' }),
    ).toBeTruthy();
    expect(requests).toContain('/api/v1/organizations/org-b/feeds/links');
    expect(screen.queryByText('Мои XML-выгрузки')).toBeNull();
  },
);

test.each([false, true])(
  'publication entry offers the correct next step when contacts verified: %s',
  async (verified) => {
    stubFetch('fetch', async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/auth/me')
          ? {
              role: 'owner',
              display_name: 'Owner',
              public_id: '17',
              email_verified_at: 'now',
              phone_verified_at: verified ? 'now' : null,
            }
          : url.endsWith('/listings?limit=3')
            ? [{ id: 'my-listing', title: 'Моя квартира', status: 'draft' }]
            : { items: [], cursor: null },
    }));
    render(<Account continueListing />);
    await screen.findByRole('heading', { name: 'Кабинет собственника' });
    if (verified) {
      expect(
        screen.getByRole('link', { name: 'Продолжить подачу объявления' }),
      ).toBeTruthy();
    } else {
      const listings = within(
        screen.getByRole('region', { name: 'Мои объявления' }),
      );
      expect(await listings.findByText('Моя квартира')).toBeTruthy();
      expect(listings.queryByRole('link', { name: 'Моя квартира' })).toBeNull();
      expect(
        screen.queryByRole('link', { name: 'Продолжить подачу объявления' }),
      ).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Подтвердить контакты для подачи' }),
      ).toBeTruthy();
    }
  },
);

test('developer company, employees, analytics and projects share only the selected active developer organization', async () => {
  const first = {
    id: 'first-dev',
    name: 'Первая компания',
    kind: 'developer',
    active: true,
    membership_role: 'owner',
    membership_active: true,
  };
  const second = {
    ...first,
    id: 'second-dev',
    name: 'Вторая компания',
    membership_role: 'member',
  };
  const requests: string[] = [];
  let revoked = false;
  sessionStorage.setItem('raui-org-builder', 'agency');
  sessionStorage.setItem('raui-org-other-builder-developer', 'first-dev');
  stubFetch('fetch', async (url) => {
    requests.push(url);
    let result: unknown = { items: [], cursor: null };
    let status = 200;
    if (url.endsWith('/auth/me')) {
      result = {
        id: 'builder',
        display_name: 'Застройщик',
        role: 'developer',
        email_verified_at: 'now',
        phone_verified_at: 'now',
      };
    } else if (url.endsWith('/v1/organizations')) {
      result = [
        { ...first, id: 'agency', name: 'Агентство', kind: 'agency' },
        first,
        second,
        { ...first, id: 'inactive', active: false },
        { ...first, id: 'removed', membership_active: false },
      ];
    } else if (url.endsWith('/workspace')) {
      const selectedSecond = url.includes('/second-dev/');
      if (selectedSecond && revoked) status = 403;
      else
        result = {
          offices: [],
          stats: {
            employees: 4,
            agents: 2,
            listings: selectedSecond ? 5 : 6,
            views: selectedSecond ? 22 : 36,
            reveals: 0,
          },
        };
    } else if (url.endsWith('/second-dev/members')) {
      result = [
        {
          user_id: 'employee',
          display_name: 'Сотрудник второй компании',
          role: 'member',
          active: true,
        },
      ];
    } else if (url.endsWith('/second-dev') && url.includes('/structures/')) {
      result = {
        complexes: [{ id: 'complex', name: 'ЖК второй компании' }],
        buildings: [],
        sections: [],
        floors: [],
        units: [],
      };
    }
    return { ok: status === 200, status, json: async () => result };
  });
  const account = render(<Account deskPage="analytics" />);
  await screen.findByRole('heading', { name: 'Аналитика компании', level: 1 });
  expect(
    screen.getByRole('link', { name: 'Компания' }).getAttribute('href'),
  ).toBe('/account?section=company');
  expect(
    screen.getByRole('link', { name: 'Сотрудники' }).getAttribute('href'),
  ).toBe('/account?section=team');
  const selection = () =>
    screen.findByRole<HTMLSelectElement>('combobox', {
      name: 'Организация застройщика',
    });
  const initial = await selection();
  expect(Array.from(initial.options, ({ value }) => value)).toEqual([
    'first-dev',
    'second-dev',
  ]);
  const analytics = within(
    await screen.findByRole('region', { name: 'Данные компании' }),
  );
  await analytics.findByText('36');
  fireEvent.change(initial, { target: { value: 'second-dev' } });
  const updatedAnalytics = within(
    await screen.findByRole('region', { name: 'Данные компании' }),
  );
  await updatedAnalytics.findByText('22');
  expect(updatedAnalytics.queryByText('36')).toBeNull();
  expect(updatedAnalytics.queryByText('Риелторы')).toBeNull();
  expect(sessionStorage.getItem('raui-org-builder-developer')).toBe(
    'second-dev',
  );
  expect(sessionStorage.getItem('raui-org-other-builder-developer')).toBe(
    'first-dev',
  );

  account.rerender(<Account deskPage="company" />);
  await screen.findByRole('heading', { name: 'Компания', level: 1 });
  expect((await selection()).value).toBe('second-dev');
  await screen.findByRole('heading', { name: 'Офисы · 0' });
  expect(screen.queryByRole('button', { name: 'Добавить офис' })).toBeNull();
  account.rerender(<Account deskPage="team" />);
  expect((await selection()).value).toBe('second-dev');
  const staff = within(
    await screen.findByRole('region', { name: 'Сотрудники застройщика' }),
  );
  await staff.findByText('Сотрудник второй компании');
  expect(
    staff.queryByRole('link', { name: 'Пригласить сотрудника' }),
  ).toBeNull();
  account.rerender(<Account deskPage="projects" />);
  expect((await selection()).value).toBe('second-dev');
  await screen.findByText('ЖК второй компании');

  revoked = true;
  account.rerender(<Account deskPage="analytics" />);
  expect((await selection()).value).toBe('second-dev');
  const deniedAnalytics = within(
    await screen.findByRole('region', { name: 'Данные компании' }),
  );
  expect((await deniedAnalytics.findByRole('alert')).textContent).toContain(
    'Нет доступа к этой компании.',
  );
  expect(deniedAnalytics.queryByText('22')).toBeNull();
  expect(
    requests.some(
      (url) =>
        url.endsWith('/listings/summary') ||
        url.includes('/organizations/agency/') ||
        url.includes('/structures/agency'),
    ),
  ).toBe(false);
});

test.each(['pending', 'rejected'])(
  '%s developer sees the registration status without requesting company data directly',
  async (approval) => {
    const requests: string[] = [];
    stubFetch('fetch', async (url) => {
      requests.push(url);
      return {
        ok: true,
        status: 200,
        json: async () =>
          url.endsWith('/auth/me')
            ? {
                id: 'builder',
                display_name: 'Застройщик',
                role: 'developer',
                registration_approval_state: approval,
              }
            : { items: [], cursor: null },
      };
    });
    render(<Account deskPage="analytics" />);
    await screen.findByText(
      approval === 'pending'
        ? /^Регистрация на проверке/
        : /^Регистрация отклонена/,
    );
    expect(
      screen.queryByRole('combobox', { name: 'Организация застройщика' }),
    ).toBeNull();
    expect(
      requests.some((url) =>
        /\/(?:organizations|structures|listings\/summary)\b/u.test(url),
      ),
    ).toBe(false);
  },
);

test('a verified seller can retry unavailable counters and see confirmed zeros', async () => {
  let attempts = 0;
  const seller = {
    id: 'seller',
    role: 'owner',
    public_id: '18',
    display_name: 'Owner',
    email_verified_at: 'now',
    phone_verified_at: 'now',
    registration_approval_state: 'approved',
  };
  stubFetch('fetch', async (url) => {
    if (url.endsWith('/listings/summary')) {
      attempts++;
      return {
        ok: attempts > 1,
        status: attempts > 1 ? 200 : 503,
        json: async () => ({ total: 0, sale: 0, rent: 0 }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.endsWith('/auth/me') ? seller : { items: [], cursor: null },
    };
  });
  render(<Account deskPage="analytics" />);
  const summary = within(
    await screen.findByRole('region', { name: 'Мои объявления' }),
  );
  await summary.findByRole('alert');
  expect(summary.queryByText('0')).toBeNull();
  fireEvent.click(summary.getByRole('button', { name: 'Повторить загрузку' }));
  await summary.findByText('Всего');
  expect(summary.getAllByText('0')).toHaveLength(3);
  expect(attempts).toBe(2);
});

test('a late listing summary cannot replace the next seller’s counters', async () => {
  const seller = {
    role: 'owner',
    email_verified_at: 'now',
    phone_verified_at: 'now',
    registration_approval_state: 'approved',
  };
  let release!: () => void;
  const firstRequest = new Promise<void>((resolve) => {
    release = resolve;
  });
  let summaryCalls = 0;
  stubFetch('fetch', async (url) => {
    let result: unknown = { items: [], cursor: null };
    if (url.endsWith('/auth/me')) {
      result = {
        ...seller,
        id: 'first',
        public_id: '1',
        display_name: 'First',
      };
    } else if (url.endsWith('/auth/login')) {
      result = {
        csrfToken: 'test-login',
        user: {
          ...seller,
          id: 'second',
          public_id: '2',
          display_name: 'Second',
        },
      };
    } else if (url.endsWith('/listings/summary')) {
      const request = ++summaryCalls;
      if (request === 1) await firstRequest;
      result =
        request === 1
          ? { total: 777, sale: 700, rent: 77 }
          : { total: 13, sale: 5, rent: 8 };
    }
    return { ok: true, status: 200, json: async () => result };
  });
  render(<Account deskPage="analytics" />);
  const first = within(
    await screen.findByRole('region', { name: 'Мои объявления' }),
  );
  expect(first.getByRole('status').textContent).toContain('Загрузка');
  expect(first.queryByRole('definition')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
  await screen.findByLabelText('Пароль');
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'qa@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'synthetic-long-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Войти$/ }));
  const next = within(
    await screen.findByRole('region', { name: 'Мои объявления' }),
  );
  await next.findByText('13');
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith('login_success');
  await act(async () => {
    release();
  });
  expect(next.getAllByRole('definition').map((dd) => dd.textContent)).toEqual([
    '13',
    '5',
    '8',
  ]);
  expect(next.queryByText('777')).toBeNull();
});

for (const state of ['pending', 'rejected']) {
  test(`${state} accounts do not load privileged collections or expose publication controls`, async () => {
    const requests: string[] = [];
    stubFetch('fetch', async (url) => {
      requests.push(url);
      return {
        ok: true,
        json: async () =>
          url.endsWith('/auth/me')
            ? {
                display_name: 'Applicant',
                public_id: '17',
                role: 'agency',
                email_verified_at: 'now',
                phone_verified_at: 'now',
                registration_approval_state: state,
              }
            : { items: [], cursor: null },
      };
    });
    render(<Account />);
    await screen.findByText('Applicant');
    expect(
      screen.queryByRole('navigation', { name: 'Разделы аккаунта' }),
    ).toBeNull();
    const listingLinks = screen.queryAllByRole('link', {
      name: 'Мои объявления',
    });
    if (state === 'pending') {
      expect(listingLinks.length).toBeGreaterThan(0);
      expect(
        listingLinks.every(
          (link) => link.getAttribute('href') === '/account/listings',
        ),
      ).toBe(true);
      const clients = screen.getByRole('link', { name: 'Мои клиенты' });
      expect(clients.getAttribute('aria-disabled')).toBe('true');
      expect(clients.hasAttribute('href')).toBe(false);
    } else {
      expect(listingLinks).toHaveLength(0);
      expect(screen.queryByRole('link', { name: 'Мои клиенты' })).toBeNull();
    }
    expect(
      screen.queryByRole('link', { name: 'Разместить объявление' }),
    ).toBeNull();
    const requestedSummary = () =>
      requests.some((url) => url.endsWith('/listings/summary'));
    if (state === 'pending') {
      await waitFor(() => expect(requestedSummary()).toBe(true));
    } else {
      expect(requestedSummary()).toBe(false);
    }
    expect(requests.some((url) => url.includes('/account/'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Выйти' })).toBeTruthy();
  });
}

test.each([
  ['owner', 'Кабинет собственника'],
  ['agent', 'Кабинет риелтора'],
  ['agency', 'Кабинет агентства'],
])(
  'Registration opens the %s cabinet when verification delivery is unavailable',
  async (roleCode, heading) => {
    let submitted: Record<string, unknown> | undefined;
    stubFetch('fetch', async (url, init) => {
      if (url.endsWith('/auth/me'))
        return {
          ok: false,
          status: 401,
          json: async () => ({ message: 'Unauthorized' }),
        };
      if (url.endsWith('/auth/register')) {
        submitted = JSON.parse(String(init?.body));
        return {
          ok: true,
          json: async () => ({ verificationDelivery: 'unavailable' }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          csrfToken: 'fixture',
          user: {
            display_name: 'Applicant',
            role: roleCode,
            public_id: '18',
            registration_approval_state: 'pending',
          },
        }),
      };
    });
    render(<Account />);
    fireEvent.click(await screen.findByRole('button', { name: 'Регистрация' }));
    const role = screen.getByLabelText('Кто вы?') as HTMLSelectElement;
    expect(role.value).toBe('');
    expect(role.required).toBe(true);
    const roleHelp = screen.getByText(
      'Роль определяет возможности личного кабинета.',
    );
    expect(role.getAttribute('aria-describedby')).toBe(roleHelp.id);
    expect(Array.from(role.options).map((option) => option.label)).toEqual([
      'Выберите роль',
      'Ищу недвижимость',
      'Собственник',
      'Агент',
      'Агентство',
      'Застройщик',
    ]);
    expect(Array.from(role.options).map((option) => option.value)).toEqual([
      '',
      'buyer',
      'owner',
      'agent',
      'agency',
      'developer',
    ]);
    fireEvent.change(screen.getByLabelText('Кто вы?'), {
      target: { value: roleCode },
    });
    fireEvent.change(screen.getByLabelText('Имя'), {
      target: { value: 'Applicant' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'owner@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'fixture-long-password' },
    });
    checkRequiredSignupDocuments();
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрироваться' }));
    await screen.findByRole('heading', { name: heading });
    expect(submitted?.role).toBe(roleCode);
    expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith(
      'registration_success',
    );
    expect(
      await screen.findByText(
        /Аккаунт создан. Не удалось подтвердить отправку письма/,
      ),
    ).toBeTruthy();
    const nav = screen.getByRole('navigation', {
      name:
        roleCode === 'owner' ? 'Разделы аккаунта' : 'Разделы кабинета партнёра',
    });
    expect(within(nav).getByRole('link', { name: 'Главная' })).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: 'Разместить объявление' }),
    ).toBeNull();
  },
);

test('notification preference shows the pending choice and rolls back a failed write before retry', async () => {
  const prefs = { in_app: true, email: true, push: false, sms: false };
  let finishPatch: (() => void) | undefined;
  const writes: unknown[] = [];
  stubFetch('fetch', async (url, init) => {
    if (url.endsWith('/auth/me'))
      return {
        ok: true,
        json: async () => ({
          id: 'buyer',
          role: 'buyer',
          display_name: 'Покупатель',
        }),
      };
    if (url.endsWith('/preferences')) {
      if (init?.method === 'PATCH') {
        writes.push(JSON.parse(String(init.body)));
        if (writes.length === 1) {
          await new Promise<void>((resolve) => {
            finishPatch = resolve;
          });
          throw new TypeError('Failed to fetch');
        }
        prefs.in_app = false;
      }
      return { ok: true, json: async () => prefs };
    }
    return {
      ok: true,
      json: async () =>
        url.endsWith('/organizations') ? [] : { items: [], cursor: null },
    };
  });
  render(<Account initialTab="notifications" />);
  await screen.findByText('Новых уведомлений нет.');
  const box = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Получать уведомления в аккаунте',
  });
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  expect(box.checked).toBe(false);
  expect(box.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(box);
  expect(box.checked).toBe(false);
  expect(screen.getByText('Сохраняем настройку…')).toBeTruthy();
  await waitFor(() => expect(finishPatch).toBeTypeOf('function'));
  await act(async () => finishPatch!());
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось сохранить настройку',
  );
  expect(box.checked).toBe(true);
  expect(box.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(box);
  await waitFor(() => expect(box.getAttribute('aria-disabled')).toBeNull());
  expect(box.checked).toBe(false);
  expect(screen.queryByText(/Не удалось сохранить настройку/)).toBeNull();
  expect(writes).toEqual([{ in_app: false }, { in_app: false }]);
});

test('Profile refresh unlocks approved collections and ignores a response after logout', async () => {
  let state = 'pending';
  let release: (() => void) | undefined;
  let delay = false;
  const requests: string[] = [];
  stubFetch('fetch', async (url) => {
    requests.push(url);
    if (url.endsWith('/auth/me')) {
      const value = {
        display_name: 'Applicant',
        public_id: '17',
        registration_approval_state: state,
      };
      if (delay)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return { ok: true, json: async () => value };
    }
    return { ok: true, json: async () => ({ items: [], cursor: null }) };
  });
  render(<Account />);
  await screen.findByText('Applicant');
  state = 'approved';
  fireEvent.click(screen.getByRole('button', { name: 'Обновить профиль' }));
  await screen.findByRole('navigation', { name: 'Разделы аккаунта' });
  expect(
    requests.filter((url) => url.includes('/account/collections/')),
  ).toHaveLength(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Профиль и подтверждение контактов' }),
  );
  delay = true;
  fireEvent.click(screen.getByRole('button', { name: 'Обновить профиль' }));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
  await screen.findByRole('heading', { name: 'Войти в аккаунт' });
  await act(async () => {
    release!();
  });
  expect(screen.queryByText('Applicant')).toBeNull();
  expect(
    requests.filter((url) => url.includes('/account/collections/')),
  ).toHaveLength(1);
});

for (const operation of ['logout', 'refresh']) {
  for (const status of [401, 403, 503]) {
    test(`${operation} HTTP ${status} ${status === 401 ? 'clears an expired identity' : 'retains the authenticated identity'}`, async () => {
      let fail = false;
      stubFetch('fetch', async (url) => {
        if (
          fail &&
          url.endsWith(operation === 'logout' ? '/auth/logout' : '/auth/me')
        )
          return { ok: false, status, json: async () => ({}) };
        return {
          ok: true,
          json: async () =>
            url.endsWith('/auth/me')
              ? {
                  display_name: 'Applicant',
                  public_id: '21',
                  registration_approval_state: 'pending',
                }
              : { items: [], cursor: null },
        };
      });
      render(<Account />);
      await screen.findByText('Applicant');
      sessionStorage.setItem('raui_csrf', 'expired-token');
      fail = true;
      fireEvent.click(
        screen.getByRole('button', {
          name: operation === 'logout' ? 'Выйти' : 'Обновить профиль',
        }),
      );
      if (status === 401) {
        await screen.findByRole('heading', { name: 'Войти в аккаунт' });
        expect(screen.queryByText('Applicant')).toBeNull();
        expect(sessionStorage.getItem('raui_csrf')).toBe('');
        expect(screen.getByRole('alert').textContent).toContain('Войдите');
      } else {
        await screen.findByText(
          'Не удалось выполнить запрос. Попробуйте ещё раз.',
        );
        expect(screen.getByText('Applicant')).toBeTruthy();
      }
    });
  }
}

test('Late expired profile refresh cannot sign out a new identity', async () => {
  let initial = true;
  let release: (() => void) | undefined;
  stubFetch('fetch', async (url) => {
    if (url.endsWith('/auth/me')) {
      if (initial) {
        initial = false;
        return {
          ok: true,
          json: async () => ({
            display_name: 'Identity A',
            public_id: '21',
            registration_approval_state: 'pending',
          }),
        };
      }
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { ok: false, status: 401, json: async () => ({}) };
    }
    if (url.endsWith('/auth/login'))
      return {
        ok: true,
        json: async () => ({
          csrfToken: 'new-session',
          user: { display_name: 'Identity B', public_id: '22' },
        }),
      };
    return { ok: true, json: async () => ({ items: [], cursor: null }) };
  });
  render(<Account />);
  await screen.findByText('Identity A');
  const expiredOldProfile = profileCallbacks.expire;
  fireEvent.click(screen.getByRole('button', { name: 'Обновить профиль' }));
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
  await screen.findByRole('heading', { name: 'Войти в аккаунт' });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'b@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'fixture-long-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
  await screen.findByText('Identity B');
  await act(async () => {
    release!();
  });
  expect(screen.getByText('Identity B')).toBeTruthy();
  await act(async () => {
    expiredOldProfile!();
  });
  expect(screen.getByText('Identity B')).toBeTruthy();
  expect(sessionStorage.getItem('raui_csrf')).toBe('new-session');
});

test('Current profile session-expiry callback clears identity and shows login', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? {
            display_name: 'Applicant',
            public_id: '21',
            registration_approval_state: 'pending',
          }
        : { items: [], cursor: null },
  }));
  render(<Account />);
  await screen.findByText('Applicant');
  await act(async () => {
    profileCallbacks.expire!();
  });
  expect(screen.getByRole('heading', { name: 'Войти в аккаунт' })).toBeTruthy();
  expect(screen.queryByText('Applicant')).toBeNull();
});

test('saved searches show distinct escaped summaries while retaining original reopen and rename definitions', async () => {
  const definitions = [
    { q: '<img src=x onerror=alert(1)> & #', price: { min: 0, max: 100 } },
    {
      regionCode: 'moscow',
      locality: 'Москва',
      attributes: { rooms: { max: 2 } },
    },
  ];
  const fetcher = vi.fn(async (url: string, options?: { method?: string }) => {
    let value: unknown = { items: [], cursor: null };
    if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
    if (url.endsWith('/saved-searches') && options?.method === 'GET')
      value = {
        items: definitions.map((definition, i) => ({
          id: String(i),
          name: 'Одинаковое имя',
          definition,
        })),
        cursor: null,
      };
    return { ok: true, json: async () => value };
  });
  stubFetch('fetch', fetcher);
  const { container } = render(<Account />);
  await screen.findByText('Buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Сохранённые поиски' }));
  await screen.findByText(
    'Поиск: <img src=x onerror=alert(1)> & # · Цена: от 0 до 100 ₽',
  );
  expect(
    screen.getByText('Регион: moscow · Город: Москва · Комнаты: до 2'),
  ).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
  const links = screen.getAllByRole('link', { name: 'Открыть поиск' });
  links.forEach((link, i) =>
    expect(link.getAttribute('href')).toBe(
      '/search?definition=' +
        encodeURIComponent(JSON.stringify(definitions[i])),
    ),
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'Переименовать' })[0]!);
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url, options]) =>
          url.endsWith('/saved-searches/0') && options?.method === 'PATCH',
      ),
    ).toBe(true),
  );
  const call = fetcher.mock.calls.find(
    ([url, options]) =>
      url.endsWith('/saved-searches/0') && options?.method === 'PATCH',
  )!;
  expect(JSON.parse((call[1] as { body: string }).body).definition).toEqual(
    definitions[0],
  );
});

test('the partner menu opens the support form, including when header and footer are absent', async () => {
  stubFetch('fetch', async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('/auth/me')
        ? { id: 'agency-support', role: 'agency', display_name: 'Агентство' }
        : { items: [], cursor: null },
  }));
  render(<Account deskPage="activity" initialTab="messages" />);
  const menu = within(
    await screen.findByRole('navigation', {
      name: 'Разделы кабинета партнёра',
    }),
  );
  expect(menu.queryByRole('button', { name: 'Служба поддержки' })).toBeNull();
  fireEvent.click(screen.getByText('Личное и настройки'));
  fireEvent.click(screen.getByRole('button', { name: 'Служба поддержки' }));
  const form = within(
    await screen.findByRole('dialog', { name: 'Служба поддержки' }),
  );
  expect(form.getByLabelText('Тема обращения')).toBeTruthy();
  expect(form.getByLabelText('Сообщение')).toBeTruthy();
  expect(
    form.getByRole('button', { name: 'Отправить обращение' }),
  ).toBeTruthy();
  expect(screen.queryByText('Запросить консультацию')).toBeNull();
});

test('an administrator opens one personal support notification, marks it read and refreshes the inbox', async () => {
  const ticketId = '22222222-2222-4222-8222-222222222222';
  let read = false;
  const requests: string[] = [];
  stubFetch('fetch', async (url, init) => {
    requests.push(url);
    let result: unknown = { items: [], cursor: null };
    if (url.endsWith('/auth/me'))
      result = { id: 'admin', role: 'admin', display_name: 'Администратор' };
    else if (url.endsWith('/notifications?limit=1'))
      result = { items: [], unreadSupportCount: read ? 0 : 3 };
    else if (url.endsWith('/notifications'))
      result = {
        items: [
          {
            id: '82',
            kind: 'support.ticket',
            ticket_id: ticketId,
            read_at: read ? '2026-11-29T12:00:00Z' : null,
            created_at: '2026-11-29T10:00:00Z',
          },
        ],
        cursor: null,
      };
    else if (url.endsWith('/preferences')) result = { in_app: true };
    else if (url.endsWith('/notifications/82/read') && init?.method === 'POST')
      read = true;
    return { ok: true, json: async () => result };
  });
  render(<Account />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Непрочитанные обращения в поддержку: 3',
    }),
  );
  const entry = within(
    (await screen.findByText('Новое обращение в поддержку')).closest(
      'article',
    )!,
  );
  expect(
    entry.getByRole('link', { name: 'Открыть обращение' }).getAttribute('href'),
  ).toBe('/admin/support?ticket=' + ticketId);
  expect(
    screen.getByRole('link', { name: 'Служба поддержки' }).getAttribute('href'),
  ).toBe('/support?write=1');
  fireEvent.click(entry.getByRole('button', { name: 'Отметить прочитанным' }));
  await entry.findByText('прочитано');
  await vi.waitFor(() =>
    expect(
      screen.queryByRole('button', {
        name: /Непрочитанные обращения в поддержку/,
      }),
    ).toBeNull(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Обновить уведомления' }));
  await vi.waitFor(() =>
    expect(
      requests.filter((url) => url.endsWith('/notifications')),
    ).toHaveLength(2),
  );
  expect(requests.some((url) => url.includes('/admin/support'))).toBe(false);
});

test('withdraws registration data consent from the account without changing the mailbox subscription', async () => {
  const requests: string[] = [];
  let active = true;
  stubFetch('fetch', async (url, init) => {
    const response = (data: unknown) => ({ ok: true, json: async () => data });
    if (url.endsWith('/auth/me'))
      return response({
        id: 'buyer',
        role: 'buyer',
        display_name: 'Покупатель',
      });
    if (url.endsWith('/auth/profile/registration-processing-consent')) {
      requests.push(init?.method ?? 'GET');
      if (init?.method === 'DELETE') active = false;
      return response({ active });
    }
    if (url.endsWith('/auth/newsletter-consent')) requests.push('newsletter');
    if (url.endsWith('/account/preferences')) return response({ in_app: true });
    return response({ items: [], cursor: null });
  });
  render(<Account />);
  await screen.findByText('Покупатель');
  fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
  const summary = await screen.findByText('Согласие при регистрации');
  expect(requests).toEqual([]);

  const details = summary.closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  const consent = within(details);
  expect(
    consent.getByRole('link', { name: 'Текст согласия на обработку данных' }),
  ).toHaveProperty('pathname', '/consent/registration');
  fireEvent.click(
    await consent.findByRole('button', { name: 'Отозвать согласие' }),
  );
  expect(await consent.findByText('Действующего согласия нет.')).toBeTruthy();
  expect(requests).toEqual(['GET', 'DELETE']);
  expect(screen.getByText('Покупатель')).toBeTruthy();
});

test('loads email marketing separately and saves or withdraws consent explicitly', async () => {
  const requests: { method: string | undefined; body?: unknown }[] = [];
  let subscribed = false;
  let loadFailed = false;
  let saveFailed = false;
  const response = (data: unknown, status = 200) => ({
    ok: status === 200,
    status,
    json: async () => data,
  });
  stubFetch('fetch', async (url, init) => {
    if (url.endsWith('/auth/me'))
      return response({
        id: 'buyer',
        role: 'buyer',
        display_name: 'Покупатель',
      });
    if (url.endsWith('/auth/newsletter-consent')) {
      const body =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push({ method: init?.method, body });
      if (init?.method === 'PATCH') {
        if (!saveFailed) {
          saveFailed = true;
          return response({}, 503);
        }
        subscribed = body.subscribed;
      } else if (!loadFailed) {
        loadFailed = true;
        return response({}, 503);
      }
      return response({ subscribed, eligible: false });
    }
    return response({ items: [], cursor: null, in_app: true });
  });
  render(<Account />);
  await screen.findByText('Покупатель');
  fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
  const summary = await screen.findByText(
    'Новости и предложения РАУИ по почте',
  );
  expect(requests).toEqual([]);
  const details = summary.closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  const label = { name: /Согласен получать от ООО/ };
  expect(screen.queryByRole('checkbox', label)).toBeNull();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось загрузить настройку рассылки.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  const checkbox = await screen.findByRole<HTMLInputElement>('checkbox', label);
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось сохранить настройку рассылки.',
  );
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  await waitFor(() => expect(checkbox.checked).toBe(true));
  expect(
    screen.getByText(
      'Подтвердите адрес электронной почты, чтобы получать письма.',
    ),
  ).toBeTruthy();
  fireEvent.click(checkbox);
  await waitFor(() => expect(checkbox.checked).toBe(false));
  expect(requests).toEqual([
    { method: 'GET' },
    { method: 'GET' },
    {
      method: 'PATCH',
      body: { subscribed: true, consentVersion: '2026-12-08' },
    },
    {
      method: 'PATCH',
      body: { subscribed: true, consentVersion: '2026-12-08' },
    },
    { method: 'PATCH', body: { subscribed: false } },
  ]);
});

for (const available of [false, true]) {
  test(`Subscription availability ${available} uses a separate inbox action`, async () => {
    const requests: string[] = [];
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => {
        requests.push(url);
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
        else if (url.endsWith('/notifications'))
          value = {
            items: [
              {
                id: '42',
                kind: 'subscription.listing.availability',
                listing_id: 'listing-one',
                event: { kind: 'availability', available },
                read_at: null,
                created_at: '2026-10-14T00:00:00Z',
              },
            ],
            cursor: null,
          };
        else if (url.endsWith('/preferences')) value = { in_app: true };
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Buyer');
    fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
    await screen.findByText(
      available ? 'Объявление снова доступно' : 'Объявление больше недоступно',
    );
    if (available)
      expect(
        screen
          .getByRole('link', { name: 'Открыть объявление' })
          .getAttribute('href'),
      ).toBe('/listings/listing-one');
    else
      expect(
        screen.queryByRole('link', { name: 'Открыть объявление' }),
      ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Отметить прочитанным' }),
    );
    await vi.waitFor(() =>
      expect(requests.some((url) => url.endsWith('/42/read'))).toBe(true),
    );
    expect(requests.some((url) => url.includes('/account/threads'))).toBe(
      false,
    );
    expect(
      screen
        .getByRole('button', { name: 'Уведомления' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });
}
test('Empty filtered notification page retains its advancing cursor', async () => {
  const requests: string[] = [];
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
      else if (url.endsWith('/notifications'))
        value = { items: [], cursor: '42' };
      else if (url.endsWith('/notifications?cursor=42'))
        value = {
          items: [
            {
              id: '41',
              kind: 'subscription.listing.availability',
              listing_id: 'listing-two',
              event: { kind: 'availability', available: false },
              read_at: null,
              created_at: '2026-10-14T00:00:00Z',
            },
          ],
          cursor: null,
        };
      else if (url.endsWith('/preferences')) value = { in_app: true };
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account />);
  await screen.findByText('Buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Показать ещё' }));
  await screen.findByText('Объявление больше недоступно');
  expect(requests.some((url) => url.endsWith('/notifications?cursor=42'))).toBe(
    true,
  );
});
for (const [priceMinor, expected] of [
  [9900, 'Цена снизилась до 99 ₽'],
  [9905, 'Цена снизилась до 99,05 ₽'],
  [9007199254740987, 'Цена снизилась до 90 071 992 547 409,87 ₽'],
] as const) {
  test(`Price-drop inbox preserves exact minor units ${priceMinor}`, async () => {
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
        else if (url.endsWith('/notifications'))
          value = {
            items: [
              {
                id: '42',
                kind: 'subscription.listing.price_drop',
                listing_id: 'listing-one',
                event: {
                  kind: 'price_drop',
                  previousPriceMinor: 9007199254740991,
                  priceMinor,
                },
                read_at: null,
                created_at: '2026-10-14T00:00:00Z',
              },
            ],
            cursor: null,
          };
        else if (url.endsWith('/preferences')) value = { in_app: true };
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Buyer');
    fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
    const price = await screen.findByText(/Цена снизилась до/);
    expect(price.textContent?.replace(/\s/g, ' ')).toBe(expected);
  });
}
test('Subscription stale mark-read failure preserves inbox navigation and unread action', async () => {
  stubFetch(
    'fetch',
    vi.fn(async (url: string) => {
      let value: unknown = { items: [], cursor: null };
      if (url.endsWith('/auth/me')) value = { display_name: 'Buyer' };
      else if (url.endsWith('/notifications'))
        value = {
          items: [
            {
              id: '42',
              kind: 'subscription.listing.availability',
              listing_id: 'listing-one',
              event: { kind: 'availability', available: false },
              read_at: null,
              created_at: '2026-10-14T00:00:00Z',
            },
          ],
          cursor: null,
        };
      else if (url.endsWith('/preferences')) value = { in_app: true };
      else if (url.endsWith('/42/read'))
        return {
          ok: false,
          status: 404,
          json: async () => ({ message: 'Уведомление недоступно' }),
        };
      return { ok: true, json: async () => value };
    }),
  );
  render(<Account />);
  await screen.findByText('Buyer');
  fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Отметить прочитанным' }),
  );
  await screen.findByText('Объект недоступен.');
  expect(
    screen
      .getByRole('button', { name: 'Уведомления' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  expect(
    (
      screen.getByRole('button', {
        name: 'Отметить прочитанным',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});
for (const delayed of ['notifications', 'preferences'])
  test(`Late subscription ${delayed} response cannot leak content or cursor across identities`, async () => {
    let identity = 'A';
    let release: (() => void) | undefined;
    stubFetch(
      'fetch',
      vi.fn(async (url: string) => {
        let value: unknown = { items: [], cursor: null };
        if (url.endsWith('/auth/me')) value = { display_name: 'Identity A' };
        else if (url.endsWith('/auth/logout')) identity = '';
        else if (url.endsWith('/auth/login')) {
          identity = 'B';
          value = {
            csrfToken: 'synthetic-csrf-B',
            user: { display_name: 'Identity B' },
          };
        } else if (url.endsWith('/notifications') && identity === 'A') {
          value = {
            items: [
              {
                id: '42',
                kind: 'subscription.listing.price_drop',
                listing_id: 'private-A',
                event: {
                  kind: 'price_drop',
                  previousPriceMinor: 10000,
                  priceMinor: 9900,
                },
                read_at: null,
                created_at: '2026-10-14T00:00:00Z',
              },
            ],
            cursor: '41',
          };
          if (delayed === 'notifications')
            await new Promise<void>((done) => {
              release = done;
            });
        } else if (url.endsWith('/preferences')) {
          value = { in_app: true };
          if (identity === 'A' && delayed === 'preferences')
            await new Promise<void>((done) => {
              release = done;
            });
        }
        return { ok: true, json: async () => value };
      }),
    );
    render(<Account />);
    await screen.findByText('Identity A');
    fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    await screen.findByRole('heading', { name: 'Войти в аккаунт' });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'b@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Пароль'), {
      target: { value: 'synthetic-long-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await screen.findByText('Identity B');
    await act(async () => {
      release!();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Уведомления' }));
    await screen.findByText('Новых уведомлений нет.');
    expect(screen.queryByText(/Цена снизилась до/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
  });
