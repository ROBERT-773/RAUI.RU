import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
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

test('the default phone prefix is not an identifier, but username autofill enables the next step', async () => {
  guest();
  render(<Account compactEntry />);
  const field = await screen.findByLabelText<HTMLInputElement>(identifier);
  const next = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Продолжить',
  });
  expect(field.autocomplete).toBe('username');
  expect(field.value).toBe('+7');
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
  expect(screen.getByLabelText('Телефон')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Получить код' })).toBeTruthy();
  click('Войти с паролем');
  expect(screen.getByLabelText(identifier)).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
});

test.each([
  ['303', 'publicId', true],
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
