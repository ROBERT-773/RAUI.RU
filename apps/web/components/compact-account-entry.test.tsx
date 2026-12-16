import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import Account from './account';
import {
  checkRequiredSignupDocuments,
  requiredSignupCheckboxes,
} from './registration-documents.test-helpers';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
const me = {
  id: 'test-user',
  public_id: '303',
  role: 'buyer',
  display_name: 'Анна',
};
const session = { user: me, csrfToken: 'test-session' };
const guest = () =>
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Гость', 401));
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const enter = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
const alternatives = () =>
  fireEvent.click(screen.getByText('Другой способ', { exact: true }));
const identifier = 'Email, ID или телефон';

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
});

test('focuses an empty username field and enables Continue on autofill', async () => {
  guest();
  render(<Account compactEntry />);
  const field = await screen.findByLabelText<HTMLInputElement>(identifier);
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Продолжить',
  });
  expect(field.autocomplete).toBe('username');
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('');
  expect(next.disabled).toBe(true);
  fireEvent.input(field, { target: { value: 'user@example.test' } });
  expect(next.disabled).toBe(false);
  fireEvent.input(field, { target: { value: '' } });
  expect(next.disabled).toBe(true);
  fireEvent.input(field, { target: { value: 'user@example.test' } });
  fireEvent.click(next);
  expect(screen.getByLabelText('Пароль')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
});

const continueButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Продолжить' });

const idButton = (digits: string) =>
  screen.getByRole('button', { name: 'Войти по ID ' + digits });

async function finishPasswordLogin(identity: {
  phone?: string;
  publicId?: string;
  email?: string;
}) {
  expect(screen.getByRole('heading', { name: 'Введите пароль' })).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
  enter('Пароль', 'test-password');
  await act(async () => click('Войти'));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith('v1/auth/login', 'POST', {
      ...identity,
      password: 'test-password',
      transport: 'cookie',
    }),
  );
  expect(api).toHaveBeenCalledTimes(2);
}

test('the first eight has an explicit ID choice and Backspace clears the prefix', async () => {
  const user = userEvent.setup();
  guest();
  render(<Account compactEntry />);
  const field = await screen.findByLabelText<HTMLInputElement>(identifier);
  await user.keyboard('8');
  expect(field.value).toBe('+7');
  expect(continueButton().disabled).toBe(true);
  expect(idButton('8')).toBeTruthy();
  expect(
    screen.getByText('Для входа по телефону введите 10 цифр после +7.'),
  ).toBeTruthy();
  await user.keyboard('{Backspace}');
  expect(field.value).toBe('');
  expect(continueButton().disabled).toBe(true);
  expect(screen.queryByRole('button', { name: /Войти по ID/ })).toBeNull();
  expect(
    screen.queryByText('Для входа по телефону введите 10 цифр после +7.'),
  ).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

test.each([
  ['8', false],
  ['8912', false],
  ['9123', false],
  ['89120000000', true],
  ['9120000000', true],
] as const)(
  'uses the literal digits of %s as a public ID only on explicit selection',
  async (digits, completePhone) => {
    const user = userEvent.setup();
    guest().mockResolvedValueOnce(session);
    render(
      <Account
        compactEntry
        emailAvailable
        smsAvailable
        onAuthenticated={vi.fn()}
      />,
    );
    const field = await screen.findByLabelText<HTMLInputElement>(identifier);
    await user.type(field, digits);
    expect(continueButton().disabled).toBe(!completePhone);
    if (!completePhone) {
      // A keyboard submit must not reinterpret a partial phone as an ID.
      await user.keyboard('{Enter}');
      expect(screen.queryByLabelText('Пароль')).toBeNull();
      expect(api).toHaveBeenCalledTimes(1);
    }
    await user.click(idButton(digits));
    await finishPasswordLogin({ publicId: digits });
  },
);

test.each(['89120000000', '9120000000', '+79120000000'])(
  'continues with the full Russian phone %s without requesting a code',
  async (digits) => {
    const user = userEvent.setup();
    guest().mockResolvedValueOnce(session);
    render(
      <Account
        compactEntry
        emailAvailable
        smsAvailable
        onAuthenticated={vi.fn()}
      />,
    );
    const field = await screen.findByLabelText<HTMLInputElement>(identifier);
    await user.type(field, digits);
    expect(field.value).toBe('+79120000000');
    expect(continueButton().disabled).toBe(false);
    if (digits.startsWith('+')) {
      expect(screen.queryByRole('button', { name: /Войти по ID/ })).toBeNull();
    } else {
      expect(idButton(digits)).toBeTruthy();
    }
    await user.click(continueButton());
    await finishPasswordLogin({ phone: '+79120000000' });
  },
);

test.each(['+7912', '+442079460958', '9223372036854775808'])(
  'does not route or send an invalid identifier %s',
  async (value) => {
    guest();
    render(
      <Account
        compactEntry
        emailAvailable
        smsAvailable
        onAuthenticated={vi.fn()}
      />,
    );
    const field = await screen.findByLabelText<HTMLInputElement>(identifier);
    enter(identifier, value);
    expect(screen.queryByRole('button', { name: /Войти по ID/ })).toBeNull();
    fireEvent.click(continueButton());
    expect(screen.queryByLabelText('Пароль')).toBeNull();
    fireEvent.submit(field.form!);
    expect(screen.queryByLabelText('Пароль')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api).toHaveBeenCalledTimes(1);
  },
);

test('typing an email starting with eight restores the literal username', async () => {
  const user = userEvent.setup();
  guest().mockResolvedValueOnce(session);
  render(<Account compactEntry emailAvailable onAuthenticated={vi.fn()} />);
  const field = await screen.findByLabelText<HTMLInputElement>(identifier);
  const email = '8912@example.test';
  await user.type(field, email);
  expect(field.value).toBe(email);
  expect(screen.queryByRole('button', { name: /Войти по ID/ })).toBeNull();
  expect(continueButton().disabled).toBe(false);
  await user.click(continueButton());
  await finishPasswordLogin({ email });
});

test('offers password entry first and keeps switching to and from SMS accessible', async () => {
  guest();
  render(
    <Account
      compactEntry
      smsAvailable
      emailAvailable
      entryTitle="Войдите, чтобы разместить объявление"
    />,
  );
  expect(
    await screen.findByRole('heading', { name: 'Вход с паролем' }),
  ).toBeTruthy();
  expect(screen.getByLabelText(identifier)).toBeTruthy();
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  click('Войти по SMS');
  expect(
    screen.getByRole('heading', {
      name: 'Войдите, чтобы разместить объявление',
    }),
  ).toBeTruthy();
  const phone = screen.getByLabelText<HTMLInputElement>('Телефон');
  expect(phone.value).toBe('+7');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Получить код' })
      .disabled,
  ).toBe(true);
  click('Войти с паролем');
  expect(screen.getByLabelText<HTMLInputElement>(identifier).value).toBe('');
  expect(api).toHaveBeenCalledTimes(1);
});

test.each([
  ['303', 'publicId', true],
  ['9223372036854775807', 'publicId', true],
  ['anna@example.test', 'email', false],
] as const)(
  'continues from %s to a password without sending a code',
  async (value, field, emailAvailable) => {
    guest().mockResolvedValueOnce(session);
    const authenticated = vi.fn();
    render(
      <Account
        compactEntry
        emailAvailable={emailAvailable}
        onAuthenticated={authenticated}
      />,
    );
    await screen.findByLabelText(identifier);
    expect(screen.queryByLabelText('Пароль')).toBeNull();
    expect(screen.queryByLabelText('Телефон')).toBeNull();
    enter(identifier, value);
    click('Продолжить');
    expect(
      screen.getByRole('heading', { name: 'Введите пароль' }),
    ).toBeTruthy();
    click('Назад');
    expect(screen.getByLabelText<HTMLInputElement>(identifier).value).toBe(
      value,
    );
    click('Продолжить');
    enter('Пароль', 'test-password');
    click('Войти');
    await waitFor(() =>
      expect(authenticated).toHaveBeenCalledExactlyOnceWith(me),
    );
    expect(api).toHaveBeenCalledTimes(2);
    expect(api).toHaveBeenLastCalledWith('v1/auth/login', 'POST', {
      [field]: value,
      password: 'test-password',
      transport: 'cookie',
    });
  },
);

test('remembers a switch back to a password before typing an email address', async () => {
  guest();
  render(<Account compactEntry emailAvailable />);
  await screen.findByLabelText(identifier);
  alternatives();
  click('Войти по коду');
  alternatives();
  click('Войти с паролем');
  expect(screen.getByRole('heading', { name: 'Вход с паролем' })).toBeTruthy();
  enter(identifier, 'anna@example.test');
  click('Продолжить');
  expect(screen.getByLabelText('Пароль')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
});

test('one Continue sends an email code, then a proven new email chooses a registration role', async () => {
  const owner = { ...me, role: 'owner' };
  guest()
    .mockResolvedValueOnce({
      challengeId: 'challenge',
      resendAfter: new Date(Date.now() + 60000).toISOString(),
      expiresAt: new Date(Date.now() + 300000).toISOString(),
    })
    .mockRejectedValueOnce(new ApiError('acceptance required', 428))
    .mockResolvedValueOnce({ ...session, user: owner });
  const authenticated = vi.fn();
  render(
    <Account compactEntry emailAvailable onAuthenticated={authenticated} />,
  );
  await screen.findByLabelText(identifier);
  enter(identifier, 'ANNA@example.test');
  alternatives();
  click('Войти по коду');
  expect(screen.queryByLabelText('Кто вы?')).toBeNull();
  click('Продолжить');
  await screen.findByRole('dialog', { name: 'Подтверждение почты' });
  expect(api).toHaveBeenLastCalledWith(
    'v1/auth/email-sign-in',
    'POST',
    expect.objectContaining({ email: 'anna@example.test' }),
    { idempotencyKey: expect.any(String) },
  );
  await act(async () => enter('Код подтверждения', '123456'));
  const verifiedRequest = vi.mocked(api).mock.calls.at(-1)?.[2];
  expect(verifiedRequest).not.toHaveProperty('registrationRole');
  enter('Кто вы?', 'owner');
  enter('Имя', 'Анна');
  checkRequiredSignupDocuments();
  await act(async () => click('Создать аккаунт'));
  expect(api).toHaveBeenLastCalledWith(
    'v1/auth/email-sign-in/confirm',
    'POST',
    expect.objectContaining({
      challengeId: 'challenge',
      code: '123456',
      registrationRole: 'owner',
    }),
  );
  expect(authenticated).toHaveBeenCalledExactlyOnceWith(owner, true);
});

test('keeps password registration and recovery accessible with delivery disabled', async () => {
  guest().mockResolvedValueOnce({}).mockResolvedValueOnce(session);
  const authenticated = vi.fn();
  render(<Account compactEntry onAuthenticated={authenticated} />);
  await screen.findByLabelText(identifier);
  enter(identifier, 'garden');
  click('Продолжить');
  expect(screen.getByRole('alert').textContent).toMatch(/цифровой ID/);
  enter(identifier, 'anna@example.test');
  expect(screen.queryByText('Другой способ', { exact: true })).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Забыли пароль?' }).getAttribute('href'),
  ).toBe('/account/forgot-password');
  expect(screen.queryByText('Войти по SMS')).toBeNull();
  expect(screen.queryByText('Роль при регистрации')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Регистрация' }).closest('details'),
  ).toBeNull();
  click('Регистрация');
  expect(document.activeElement).toBe(screen.getByLabelText('Кто вы?'));
  expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe(
    'anna@example.test',
  );
  enter('Кто вы?', 'buyer');
  enter('Имя', 'Анна');
  enter('Пароль', 'test-password');
  const [terms, privacy, rules] = requiredSignupCheckboxes();
  expect(
    [terms, privacy, rules].every((item) => item?.required && !item.checked),
  ).toBe(true);
  expect(
    screen.queryByRole('checkbox', {
      name: /согласие на обработку персональных данных при регистрации/i,
    }),
  ).toBeNull();
  const newsletter = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /Согласен получать от ООО/,
  });
  expect(newsletter.checked).toBe(false);
  expect(newsletter.required).toBe(false);
  expect(
    screen
      .getByRole('link', { name: 'Текст согласия на рассылку' })
      .getAttribute('href'),
  ).toBe('/consent/newsletter');
  for (const [name, path] of [
    ['Пользовательское соглашение', '/terms'],
    ['политикой обработки персональных данных', '/privacy'],
    ['правилами размещения объявлений', '/support/placement-rules'],
    ['условиями оказания услуг', '/terms'],
  ] as const) {
    const link = screen.getByRole('link', { name });
    expect(link.getAttribute('href')).toBe(path);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  }
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Зарегистрироваться',
  });
  expect(submit.disabled).toBe(true);
  click('Зарегистрироваться');
  expect(authenticated).not.toHaveBeenCalled();
  fireEvent.click(terms!);
  fireEvent.click(privacy!);
  expect(submit.disabled).toBe(true);
  fireEvent.click(rules!);
  expect(submit.disabled).toBe(false);
  fireEvent.click(privacy!);
  expect(submit.disabled).toBe(true);
  fireEvent.click(privacy!);
  click('Зарегистрироваться');
  await waitFor(() =>
    expect(authenticated).toHaveBeenCalledExactlyOnceWith(me, true),
  );
  expect(api).toHaveBeenCalledWith('v1/auth/register', 'POST', {
    email: 'anna@example.test',
    displayName: 'Анна',
    acceptance: {
      termsAccepted: true,
      privacyAcknowledged: true,
      termsVersion: '2026-11-29',
      privacyVersion: '2026-11-29',
      listingRulesAccepted: true,
      listingRulesVersion: '2026-12-13',
    },
    password: 'test-password',
    role: 'buyer',
  });
});

test('notifies the owner immediately when an existing session is found', async () => {
  vi.mocked(api).mockResolvedValueOnce(me);
  const authenticated = vi.fn();
  const renderEntry = vi.fn();
  render(
    <Account
      compactEntry
      onAuthenticated={authenticated}
      renderEntry={renderEntry}
    />,
  );
  await waitFor(() =>
    expect(authenticated).toHaveBeenCalledExactlyOnceWith(me),
  );
  expect(api).toHaveBeenCalledTimes(1);
  expect(renderEntry).not.toHaveBeenCalled();
});
