import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import PhoneOtpForm from './phone-otp-form';
import { ApiError, api } from '../lib/client';
vi.mock(import('../lib/client'), async (load) => ({
  ...(await load()),
  api: vi.fn(),
}));
const allocation = (delivery = 'accepted') => ({
  challengeId: '11111111-1111-4111-8111-111111111111',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  resendAfter: new Date(Date.now() + 60_000).toISOString(),
  delivery,
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});
async function request() {
  fireEvent.change(screen.getByLabelText('Номер телефона для SMS'), {
    target: { value: '+79991234567' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить код' }));
}

test('prefills the Russian code and canonicalizes a pasted domestic number', async () => {
  vi.mocked(api).mockResolvedValue(allocation());
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  const input = screen.getByLabelText<HTMLInputElement>(
    'Номер телефона для SMS',
  );
  expect(input.value).toBe('+7');
  fireEvent.change(input, { target: { value: '8 (999) 123-45-67' } });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить код' }));
  await screen.findByText(/Код отправлен на/);
  expect(input.value).toBe('+79991234567');
  expect(api).toHaveBeenCalledWith(
    'v1/auth/verification/phone/otp',
    'POST',
    { phone: '+79991234567' },
    { idempotencyKey: expect.any(String) },
  );
});
for (const [delivery, copy] of [
  ['accepted', 'Код отправлен на +79991234567.'],
  [
    'unknown',
    'Оставьте эту страницу открытой. СМС может прийти с задержкой. Когда получите сообщение, введите код.',
  ],
  ['unavailable', 'SMS сейчас недоступно. Повторите запрос позже.'],
] as const)
  test(`dispatch ${delivery} is bounded and never implies verification`, async () => {
    vi.mocked(api).mockResolvedValue(allocation(delivery));
    render(<PhoneOtpForm onConfirmed={vi.fn()} />);
    await request();
    await screen.findByText(copy);
    expect(screen.queryByText('Контакт подтверждён.')).toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'Отправить код повторно',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(api).toHaveBeenCalledWith(
      'v1/auth/verification/phone/otp',
      'POST',
      { phone: '+79991234567' },
      { idempotencyKey: expect.any(String) },
    );
  });
test('opens phone verification while delivery is pending and stops polling after a definite failure', async () => {
  vi.useFakeTimers();
  vi.mocked(api)
    .mockResolvedValueOnce({ ...allocation('unknown'), deliveryStatus: true })
    .mockResolvedValueOnce({
      delivery: 'unavailable',
      deliveryError: 'insufficient_balance',
    });
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  await act(async () => {
    await request();
  });
  expect(screen.getByLabelText('SMS-код из 6 цифр')).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(api).toHaveBeenLastCalledWith(
    `v1/auth/verification/phone/otp/${allocation().challengeId}/delivery`,
  );
  expect(screen.getByRole('status').textContent).toContain(
    'Отправка СМС временно приостановлена',
  );
  expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(8000));
  expect(api).toHaveBeenCalledTimes(2);
});
test('six digit text preserves leading zeroes, clears code and refreshes authoritative profile', async () => {
  const confirmed = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce(allocation())
    .mockResolvedValueOnce({ verified: true });
  render(<PhoneOtpForm onConfirmed={confirmed} />);
  await request();
  await screen.findByText(/Код отправлен на/);
  const input = screen.getByLabelText('SMS-код из 6 цифр') as HTMLInputElement;
  expect(input.type).toBe('text');
  expect(input.inputMode).toBe('numeric');
  expect(input.autocomplete).toBe('one-time-code');
  fireEvent.change(input, { target: { value: '000123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  await act(async () => {});
  expect(api).toHaveBeenCalledWith(
    'v1/auth/verification/phone/otp/confirm',
    'POST',
    { challengeId: allocation().challengeId, code: '000123' },
  );
  expect(input.value).toBe('');
  expect(confirmed).toHaveBeenCalledTimes(1);
  expect(localStorage.length).toBe(0);
});
test('duplicate submissions allocate once and unmounted result cannot expose challenge', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const confirmed = vi.fn();
  const view = render(<PhoneOtpForm onConfirmed={confirmed} />);
  await request();
  fireEvent.submit(
    screen.getByLabelText('Номер телефона для SMS').closest('form')!,
  );
  expect(api).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(async () => finish(allocation()));
  expect(confirmed).not.toHaveBeenCalled();
});
test('unmounted confirmation cannot refresh a new identity', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api)
    .mockResolvedValueOnce(allocation())
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  const confirmed = vi.fn();
  const view = render(<PhoneOtpForm onConfirmed={confirmed} />);
  await request();
  await screen.findByText(/Код отправлен на/);
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  view.unmount();
  await act(async () => finish({ verified: true }));
  expect(confirmed).not.toHaveBeenCalled();
});
test('expired challenge refuses confirmation and clears code', async () => {
  vi.useFakeTimers();
  vi.mocked(api).mockResolvedValue({
    ...allocation(),
    expiresAt: new Date(Date.now() + 1000).toISOString(),
  });
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  await request();
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  await act(async () => vi.advanceTimersByTime(2000));
  expect(
    (
      screen.getByRole('button', {
        name: 'Подтвердить телефон',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (screen.getByLabelText('SMS-код из 6 цифр') as HTMLInputElement).value,
  ).toBe('');
  expect(api).toHaveBeenCalledTimes(1);
});
test.each([
  { retryAfterSeconds: 7, expected: 7 },
  { retryAfterSeconds: undefined, expected: 60 },
])(
  '429 prevents a new allocation for $expected seconds',
  async ({ retryAfterSeconds, expected }) => {
    vi.useFakeTimers();
    vi.mocked(api)
      .mockRejectedValueOnce(
        Object.assign(new Error('Повторите позже'), {
          status: 429,
          ...(retryAfterSeconds && { retryAfterSeconds }),
        }),
      )
      .mockResolvedValueOnce(allocation());
    render(<PhoneOtpForm onConfirmed={vi.fn()} />);
    await request();
    await act(async () => {});
    const button = screen.getByRole('button', {
      name: 'Отправить код',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime((expected - 1) * 1000));
    expect(button.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime(1000));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await act(async () => {});
    expect(api).toHaveBeenCalledTimes(2);
  },
);
test('uncertain network outcome retries same allocation key and body without automatic resend', async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new Error('Сеть недоступна'))
    .mockResolvedValueOnce(allocation('unknown'));
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  await request();
  await screen.findByRole('alert');
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Проверить результат запроса' }),
  );
  await screen.findByText(/СМС может прийти с задержкой/);
  expect(vi.mocked(api).mock.calls[1]).toEqual(vi.mocked(api).mock.calls[0]);
});

test('old identity allocation cannot leak into remounted phone form', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const confirmed = vi.fn();
  const view = render(<PhoneOtpForm key="first" onConfirmed={confirmed} />);
  await request();
  view.rerender(<PhoneOtpForm key="second" onConfirmed={confirmed} />);
  await act(async () => finish(allocation()));
  expect(
    (screen.getByLabelText('Номер телефона для SMS') as HTMLInputElement).value,
  ).toBe('+7');
  expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  expect(screen.queryByText(/Код отправлен на/)).toBeNull();
});
test('malformed allocation never exposes a challenge or claims SMS dispatch', async () => {
  vi.mocked(api).mockResolvedValue({
    ...allocation(),
    delivery: 'constructor',
  });
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  await request();
  await screen.findByRole('alert');
  expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  expect(screen.queryByText(/Доставка не подтверждена/)).toBeNull();
});
test('wrong code clears entered digits, leaves confirmation available and does not refresh profile', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(allocation())
    .mockRejectedValueOnce(new Error('Код недействителен'));
  const confirmed = vi.fn();
  render(<PhoneOtpForm onConfirmed={confirmed} />);
  await request();
  await screen.findByLabelText('SMS-код из 6 цифр');
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  await screen.findByRole('alert');
  expect(
    (screen.getByLabelText('SMS-код из 6 цифр') as HTMLInputElement).value,
  ).toBe('');
  expect(confirmed).not.toHaveBeenCalled();
});

test('a verification lock drops the old code form and prevents resending until the server deadline', async () => {
  const confirmed = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce(allocation())
    .mockRejectedValueOnce(
      new ApiError('Слишком много попыток', 429, 900, 'verification'),
    );
  render(<PhoneOtpForm onConfirmed={confirmed} />);
  await request();
  fireEvent.change(await screen.findByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить телефон' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Слишком много попыток',
  );
  expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить код' })
      .disabled,
  ).toBe(true);
  expect(screen.getByRole('timer').textContent).toContain('15:00');
  expect(confirmed).not.toHaveBeenCalled();
});

test('explicit resend after server cooldown uses a new allocation key and clears old code', async () => {
  vi.useFakeTimers();
  vi.mocked(api).mockImplementation(async () => allocation());
  render(<PhoneOtpForm onConfirmed={vi.fn()} />);
  await request();
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('SMS-код из 6 цифр'), {
    target: { value: '000123' },
  });
  await act(async () => vi.advanceTimersByTime(59_000));
  expect(
    (
      screen.getByRole('button', {
        name: 'Отправить код повторно',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(screen.getByText('Повторная отправка через 0:01.')).toBeTruthy();
  await act(async () => vi.advanceTimersByTime(1000));
  expect(
    (
      screen.getByRole('button', {
        name: 'Отправить код повторно',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить код повторно' }),
  );
  await act(async () => {});
  expect(api).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api).mock.calls[1]?.[3]?.idempotencyKey).not.toBe(
    vi.mocked(api).mock.calls[0]?.[3]?.idempotencyKey,
  );
  expect(
    (screen.getByLabelText('SMS-код из 6 цифр') as HTMLInputElement).value,
  ).toBe('');
});
for (const status of [401, 503])
  test(`OTP request failure ${status} expires only unauthorized sessions`, async () => {
    vi.mocked(api).mockRejectedValue(
      Object.assign(new Error('Запрос недоступен'), { status }),
    );
    const expired = vi.fn();
    render(<PhoneOtpForm onConfirmed={vi.fn()} onSessionExpired={expired} />);
    await request();
    await screen.findByRole('alert');
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(screen.queryByLabelText('SMS-код из 6 цифр')).toBeNull();
  });
