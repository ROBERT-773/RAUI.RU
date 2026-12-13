import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import PhoneSignIn from './phone-sign-in';
import {
  checkRequiredSignupDocuments,
  openAdditionalSignupConsents,
} from './registration-documents.test-helpers';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});
const path = 'v1/auth/phone-sign-in';
test.each([90, undefined])(
  'restores lost focus after an SMS rate limit with retry %s',
  async (delay) => {
    vi.mocked(api).mockRejectedValueOnce(
      new ApiError('Ограничение', 429, delay),
    );
    render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Телефон' }), {
      target: { value: '89991234567' },
    });
    const request = screen.getByRole('button', { name: 'Получить код' });
    // Simulate Chrome clearing focus when the submit button is disabled.
    screen.getByRole('textbox', { name: 'Телефон' }).blur();
    fireEvent.click(request);
    const feedback = await screen.findByRole(delay ? 'status' : 'alert');
    expect(document.activeElement).toBe(feedback);
    expect(api).toHaveBeenCalledOnce();
  },
);
const challenge = { challengeId: 'test-challenge', delivery: 'accepted' };
const session = {
  kind: 'session',
  user: { id: 'test-user' },
  csrfToken: 'test-csrf',
};
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
async function begin() {
  const number = screen.getByRole('textbox', { name: 'Мобильный телефон' });
  fireEvent.change(number, { target: { value: '8 (900) 123-45-67' } });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  return number;
}
test.each([
  ['+7 (999) 123-45-67', '+79991234567'],
  ['8 (999) 123-45-67', '+79991234567'],
  ['905 000-00-08', '+79050000008'],
  ['7 (905) 000-00-08', '+79050000008'],
])(
  'pastes a complete phone number %s after the default prefix',
  async (pasted, expected) => {
    const user = userEvent.setup();
    vi.mocked(api).mockResolvedValueOnce(challenge);
    render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
    const phone = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Телефон',
    });
    expect(phone.value).toBe('+7');
    await user.click(phone);
    await user.keyboard('{End}');
    await user.paste(pasted);
    expect(phone.value).toBe(expected);
    await user.click(screen.getByRole('button', { name: 'Получить код' }));
    expect(vi.mocked(api).mock.calls[0]?.[2]).toMatchObject({
      phone: expected,
    });
  },
);

test('foreign phone input keeps SMS sending disabled', async () => {
  const user = userEvent.setup();
  render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
  const phone = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Телефон',
  });
  await user.click(phone);
  await user.keyboard('{End}');
  await user.paste('+44 20 7946 0958');
  fireEvent.blur(phone);
  expect(
    screen.getByText('Введите +7 и 10 цифр, например +7 999 123-45-67.'),
  ).toBeTruthy();
  const request = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Получить код',
  });
  expect(request.disabled).toBe(true);
  await user.click(request);
  expect(api).not.toHaveBeenCalled();
});

test('consumes a typed trunk eight immediately and sends the ten following digits', async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValueOnce(challenge);
  render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
  const phone = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Телефон',
  });
  const requestCode = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Получить код',
  });
  expect(requestCode.disabled).toBe(true);
  await user.click(phone);
  await user.keyboard('{End}8');
  expect(phone.value).toBe('+7');
  await user.keyboard('905000000');
  expect(requestCode.disabled).toBe(true);
  await user.keyboard('8');
  expect(requestCode.disabled).toBe(false);
  expect(phone.value).toBe('+79050000008');
  await user.click(screen.getByRole('button', { name: 'Получить код' }));
  expect(vi.mocked(api).mock.calls[0]?.[2]).toMatchObject({
    phone: '+79050000008',
  });
});

test('accepts mobile digits in place of the entire field and preserves interior edits', async () => {
  const user = userEvent.setup();
  render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
  const phone = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Телефон',
  });
  await user.click(phone);
  phone.select();
  await user.keyboard('9050000008');
  expect(phone.value).toBe('+79050000008');
  phone.setSelectionRange(3, 4);
  await user.keyboard('8');
  expect(phone.value).toBe('+79850000008');
  phone.select();
  await user.paste('8 (905) 000-00-08');
  expect(phone.value).toBe('+79050000008');
});

test('keeps a subscriber eight after an explicit country or trunk prefix', async () => {
  const user = userEvent.setup();
  render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
  const phone = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Телефон',
  });
  await user.click(phone);
  await user.keyboard('{End}88000000000');
  expect(phone.value).toBe('+78000000000');
  phone.select();
  await user.keyboard('+78000000000');
  expect(phone.value).toBe('+78000000000');
});

test.each(['+79050000', '+790500000008'])(
  'keeps an incomplete or overlong Russian number %s on the entry screen',
  async (value) => {
    render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
    const phone = screen.getByRole('textbox', { name: 'Телефон' });
    fireEvent.change(phone, { target: { value } });
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Получить код' })
        .disabled,
    ).toBe(true);
    fireEvent.blur(phone);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  },
);

test('lets a visitor delete the default phone prefix and edit another country code', async () => {
  const user = userEvent.setup();
  render(<PhoneSignIn compactEntry onSession={vi.fn()} onOther={vi.fn()} />);
  const phone = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Телефон',
  });
  await user.click(phone);
  await user.keyboard('{End}{Backspace}{Backspace}');
  expect(phone.value).toBe('');
  await user.type(phone, '+44123{Backspace}');
  expect(phone.value).toBe('+4412');
  expect(api).not.toHaveBeenCalled();
});

const confirmed = () =>
  vi.mocked(api).mock.calls.filter(([url]) => url === path + '/confirm');
test('opens an accessible code dialog, takes a pasted six-digit code and submits it once', async () => {
  const done = vi.fn(),
    pending = deferred<typeof session>();
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockImplementationOnce(() => pending.promise);
  render(<PhoneSignIn onSession={done} onOther={vi.fn()} />);
  const user = userEvent.setup();
  await begin();
  const dialog = await screen.findByRole('dialog', {
    name: 'Подтверждение телефона',
  });
  const field = within(dialog).getByRole('textbox', {
    name: 'Код подтверждения',
  });
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute('autocomplete')).toBe('one-time-code');
  const cells = field.parentElement!.querySelectorAll(
    '[aria-hidden="true"] > span',
  );
  expect(cells.length).toBe(6);
  fireEvent.change(field, { target: { value: '12' } });
  expect(Array.from(cells, (cell) => cell.textContent)).toEqual([
    '1',
    '2',
    '',
    '',
    '',
    '',
  ]);
  fireEvent.change(field, { target: { value: '' } });
  await user.click(within(dialog).getByText('Не приходит код'));
  const helpLink = within(dialog).getByRole('link', {
    name: 'Написать в поддержку',
  });
  expect(helpLink.getAttribute('href')).toBe('/support?write=1&topic=login');
  expect(helpLink.getAttribute('target')).toBe('_blank');
  expect(vi.mocked(api)).toHaveBeenCalledTimes(1);
  await user.click(within(dialog).getByText('Не приходит код'));
  await user.click(field);
  expect(within(dialog).getByText(/Введите 6 цифр из СМС/)).toBeTruthy();
  expect(
    within(dialog).queryByRole('button', { name: 'Подтвердить код' }),
  ).toBeNull();
  await user.paste('0123456');
  expect(confirmed()).toHaveLength(0);
  await user.paste('012 345');
  expect(confirmed()).toHaveLength(1);
  fireEvent.submit(field.closest('form')!);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(confirmed()[0]).toEqual([
    path + '/confirm',
    'POST',
    {
      code: '012345',
      phone: '+79001234567',
      browserKey: expect.any(String),
      challengeId: 'test-challenge',
    },
  ]);
  expect(recordStatisticsGoal).not.toHaveBeenCalled();
  await act(async () => pending.resolve(session));
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith('login_success');
  expect(done).toHaveBeenCalledExactlyOnceWith(session);
});
test('partial codes do not submit; network errors allow manually retrying the same code, then signup can finish', async () => {
  const done = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce({ ...challenge, delivery: 'unknown' })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ kind: 'signup', signupToken: 'proof' })
    .mockResolvedValueOnce(session);
  render(<PhoneSignIn onSession={done} onOther={vi.fn()} />);
  await begin();
  const field = await screen.findByLabelText('Код подтверждения');
  expect(
    screen.getByText(/СМС может прийти с небольшой задержкой/),
  ).toBeTruthy();
  fireEvent.input(field, { target: { value: '01234' } });
  expect(confirmed()).toHaveLength(0);
  fireEvent.input(field, { target: { value: '012345' } });
  await screen.findByRole('alert');
  expect(confirmed()).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Подтвердить код' })).toBeNull();
  await userEvent
    .setup()
    .type(screen.getByLabelText('Код подтверждения'), '012345');
  const role = await screen.findByLabelText('Кто вы?');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }));
  expect(screen.getByLabelText('Пароль').getAttribute('type')).toBe('text');
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть пароль' }));
  expect(screen.getByLabelText('Пароль').getAttribute('type')).toBe('password');
  fireEvent.change(role, { target: { value: 'owner' } });
  fireEvent.change(screen.getByLabelText('Имя'), {
    target: { value: 'Гость' },
  });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'guest@example.test' },
  });
  fireEvent.change(screen.getByLabelText('Пароль'), {
    target: { value: 'example-password-42' },
  });
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /Я принимаю Пользовательское соглашение/,
  });
  expect(checkbox.checked).toBe(false);
  openAdditionalSignupConsents();
  const newsletter = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /Согласен получать от ООО/,
  });
  expect(newsletter.checked).toBe(false);
  const processing = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /согласие на обработку персональных данных при регистрации/i,
  });
  expect(processing.checked).toBe(false);
  fireEvent.click(processing);
  fireEvent.click(newsletter);
  checkRequiredSignupDocuments();
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }));
  await act(async () => {});
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith(
    'registration_success',
  );
  expect(confirmed()).toHaveLength(2);
  expect(api).toHaveBeenLastCalledWith(
    path + '/register',
    'POST',
    expect.objectContaining({
      signupToken: 'proof',
      role: 'owner',
      acceptance: {
        termsAccepted: true,
        privacyAcknowledged: true,
        termsVersion: '2026-11-29',
        privacyVersion: '2026-11-29',
        listingRulesAccepted: true,
        listingRulesVersion: '2026-12-13',
        newsletterConsentVersion: '2026-12-08',
        processingConsentVersion: '2026-12-08',
      },
    }),
  );
  expect(done).toHaveBeenCalledExactlyOnceWith({
    ...session,
    newlyRegistered: true,
  });
});
test('closes or changes the number before verification, focuses the phone and ignores stale delivery', async () => {
  const old = deferred<typeof challenge>(),
    onOther = vi.fn(),
    onSession = vi.fn();
  vi.mocked(api)
    .mockImplementationOnce(() => old.promise)
    .mockResolvedValue({ ...challenge, challengeId: 'fresh' });
  render(<PhoneSignIn onOther={onOther} onSession={onSession} />);
  const phone = await begin();
  expect((phone as HTMLInputElement).disabled).toBe(false);
  fireEvent.change(phone, { target: { value: '+79001234568' } });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  await screen.findByRole('dialog');
  await act(async () => old.resolve({ ...challenge, delivery: 'unavailable' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByLabelText('Код подтверждения'), {
    target: { value: '01' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Изменить номер' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(phone);
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  const reopened = await screen.findByRole('dialog');
  expect(
    (screen.getByLabelText('Код подтверждения') as HTMLInputElement).value,
  ).toBe('');
  fireEvent(reopened, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Другой способ' }));
  expect(onOther).toHaveBeenCalledOnce();
  expect(confirmed()).toHaveLength(0);
  expect(onSession).not.toHaveBeenCalled();
});
test('a rejected code allows a corrected code to be confirmed once', async () => {
  const done = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockRejectedValueOnce(new ApiError('invalid', 401))
    .mockResolvedValueOnce(session);
  render(<PhoneSignIn onOther={vi.fn()} onSession={done} />);
  await begin();
  const field = await screen.findByLabelText('Код подтверждения');
  fireEvent.change(field, { target: { value: '123456' } });
  await screen.findByText('Код неверный или истёк.');
  fireEvent.change(field, { target: { value: '123457' } });
  await act(async () => {});
  expect(confirmed()).toHaveLength(2);
  expect(done).toHaveBeenCalledOnce();
});

test('recovery for an unknown phone returns to the number without creating an account', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockResolvedValueOnce({ kind: 'signup', signupToken: 'test-proof' });
  const done = vi.fn();
  render(<PhoneSignIn recoveryMode onOther={vi.fn()} onSession={done} />);
  expect(
    screen.getByRole('heading', { name: 'Восстановить доступ' }),
  ).toBeTruthy();
  const phone = await begin();
  const field = await screen.findByLabelText('Код подтверждения');
  await act(async () =>
    fireEvent.change(field, { target: { value: '000234' } }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(/проверьте номер/i);
  expect(document.activeElement).toBe(phone);
  expect(done).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(2);
});
test('enrolling an existing phone still needs the password and a deliberate submission', async () => {
  const enrolled = vi.fn();
  vi.mocked(api).mockResolvedValueOnce(challenge).mockResolvedValueOnce({});
  render(
    <PhoneSignIn
      enrollmentPhone="+79001234567"
      onEnrolled={enrolled}
      onOther={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  const code = await screen.findByLabelText('Код из SMS');
  fireEvent.change(code, { target: { value: '001234' } });
  expect(vi.mocked(api).mock.calls).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('Текущий пароль'), {
    target: { value: 'test-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подключить' }));
  await act(async () => {});
  expect(api).toHaveBeenLastCalledWith(
    path + '/enroll',
    'POST',
    expect.objectContaining({ code: '001234', password: 'test-password' }),
  );
  expect(enrolled).toHaveBeenCalledOnce();
});

test('a delayed resend for a previous phone cannot replace a new session', async () => {
  const old = {
    ...challenge,
    resendAfter: new Date(Date.now() - 5000).toISOString(),
  };
  const delayed = deferred<typeof old>();
  const next = { ...old, challengeId: 'current' };
  const done = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce(old)
    .mockImplementationOnce(() => delayed.promise)
    .mockResolvedValueOnce(next)
    .mockResolvedValueOnce(session);
  render(<PhoneSignIn onOther={vi.fn()} onSession={done} />);
  const number = await begin();
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Отправить новый код' }));
  fireEvent.click(screen.getByRole('button', { name: 'Изменить номер' }));
  fireEvent.change(number, { target: { value: '+79001234569' } });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  const field = await screen.findByLabelText('Код подтверждения');
  await act(async () =>
    fireEvent.input(field, { target: { value: '001239' } }),
  );
  await act(async () => delayed.resolve({ ...old, challengeId: 'stale' }));
  expect(done).toHaveBeenCalledExactlyOnceWith(session);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(confirmed()[0]?.[2]).toEqual(
    expect.objectContaining({ challengeId: 'current', phone: '+79001234569' }),
  );
});
test('a known unavailable delivery leaves an alternative sign-in and never opens a code dialog', async () => {
  vi.mocked(api).mockResolvedValueOnce({
    ...challenge,
    delivery: 'unavailable',
  });
  const other = vi.fn();
  render(<PhoneSignIn onOther={other} onSession={vi.fn()} />);
  await begin();
  await screen.findByRole('alert');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Другой способ' }));
  expect(other).toHaveBeenCalledOnce();
});

test('opens the SMS dialog before dispatch and shows a provider rejection from the same challenge', async () => {
  vi.useFakeTimers();
  sessionStorage.clear();
  vi.mocked(api)
    .mockResolvedValueOnce({
      ...challenge,
      delivery: 'unknown',
      deliveryStatus: true,
      resendAfter: new Date(Date.now() + 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    })
    .mockResolvedValueOnce({
      delivery: 'unavailable',
      deliveryError: 'invalid_number',
    });
  render(<PhoneSignIn onOther={vi.fn()} onSession={vi.fn()} />);
  await act(async () => {
    await begin();
  });
  expect(screen.getByLabelText('Код подтверждения')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  const first = vi.mocked(api).mock.calls[0]?.[2] as { browserKey: string };
  expect(api).toHaveBeenLastCalledWith(path + '/delivery', 'POST', {
    challengeId: challenge.challengeId,
    browserKey: first.browserKey,
    phone: '+79001234567',
  });
  expect(screen.getByRole('alert').textContent).toContain('Проверьте номер');
  expect(screen.queryByLabelText('Код подтверждения')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(8000));
  expect(api).toHaveBeenCalledTimes(2);
});

test('stops read-only delivery checks when the dialog is dismissed', async () => {
  vi.useFakeTimers();
  sessionStorage.clear();
  vi.mocked(api).mockResolvedValueOnce({
    ...challenge,
    delivery: 'unknown',
    deliveryStatus: true,
    resendAfter: new Date(Date.now() + 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  render(<PhoneSignIn onOther={vi.fn()} onSession={vi.fn()} />);
  await act(async () => {
    await begin();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Изменить номер' }));
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(api).toHaveBeenCalledTimes(1);
  sessionStorage.clear();
});

test('uses the server deadline and a new key for the next code, reusing that key after a lost response', async () => {
  vi.useFakeTimers();
  const issuedAt = new Date('2026-01-01T09:00:00.000Z').getTime();
  vi.setSystemTime(issuedAt);
  const first = {
    ...challenge,
    resendAfter: new Date(issuedAt + 3000).toISOString(),
  };
  const second = {
    ...first,
    challengeId: 'next',
    resendAfter: new Date(issuedAt + 64000).toISOString(),
  };
  const reply = deferred<typeof second>();
  vi.mocked(api)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementationOnce(() => reply.promise)
    .mockResolvedValueOnce(session);
  const done = vi.fn();
  render(<PhoneSignIn onOther={vi.fn()} onSession={done} />);
  await act(async () => {
    await begin();
  });
  const button = () =>
    screen.getByRole('button', {
      name: 'Отправить новый код',
    }) as HTMLButtonElement;
  const timer = () =>
    screen.getByRole('timer', { name: 'До повторной отправки' });
  expect(timer().textContent).toContain('0:03');
  expect(button().disabled).toBe(true);
  fireEvent.click(button());
  expect(api).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTime(3000));
  expect(button().disabled).toBe(false);
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Проверить отправку' }));
  expect(vi.mocked(api).mock.calls[1]?.[3]?.idempotencyKey).not.toBe(
    vi.mocked(api).mock.calls[0]?.[3]?.idempotencyKey,
  );
  expect(vi.mocked(api).mock.calls[2]).toEqual(vi.mocked(api).mock.calls[1]);
  const field = screen.getByLabelText('Код подтверждения') as HTMLInputElement;
  expect(field.readOnly).toBe(true);
  fireEvent.change(field, { target: { value: '012345' } });
  expect(confirmed()).toHaveLength(0);
  await act(async () => reply.resolve(second));
  expect(button().disabled).toBe(true);
  expect(
    (screen.getByLabelText('Код подтверждения') as HTMLInputElement).value,
  ).toBe('');
  await act(async () =>
    fireEvent.input(screen.getByLabelText('Код подтверждения'), {
      target: { value: '012345' },
    }),
  );
  expect(confirmed()[0]?.[2]).toEqual(
    expect.objectContaining({ challengeId: 'next', code: '012345' }),
  );
  expect(done).toHaveBeenCalledOnce();
});
