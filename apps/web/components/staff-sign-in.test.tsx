import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import StaffSignIn from './staff-sign-in';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test('native validity blocks empty credentials and accepts a silent password-manager fill', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('Mock rejection'));
  render(<StaffSignIn />);
  const email = screen.getByLabelText<HTMLInputElement>('Электронная почта');
  const password = screen.getByLabelText<HTMLInputElement>('Пароль');
  const next = screen.getByRole('button', { name: 'Войти' });
  expect(email.autocomplete).toBe('username');
  expect(password.autocomplete).toBe('current-password');
  expect(email.form?.checkValidity()).toBe(false);
  fireEvent.click(next);
  expect(api).not.toHaveBeenCalled();

  // Password managers do not always dispatch an input or change event.
  email.value = 'staff@example.test';
  password.value = 'local-only-password';
  expect(email.form?.checkValidity()).toBe(true);
  fireEvent.click(next);
  expect(api).toHaveBeenCalledWith('v1/auth/staff-sign-in/password', 'POST', {
    email: email.value,
    password: password.value,
  });
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Проверьте данные для входа',
  );
});

test('the SMS form requires a phone and does not request a code when empty', () => {
  render(<StaffSignIn />);
  fireEvent.click(screen.getByRole('button', { name: 'По SMS' }));
  const phone = screen.getByLabelText<HTMLInputElement>('Номер телефона');
  expect(phone.form?.checkValidity()).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  expect(api).not.toHaveBeenCalled();
  phone.value = '+7 (999) 000-00-00';
  expect(phone.form?.checkValidity()).toBe(true);
});

function openSms() {
  render(<StaffSignIn />);
  fireEvent.click(screen.getByRole('button', { name: 'По SMS' }));
  return screen.getByLabelText<HTMLInputElement>('Номер телефона');
}
const request = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Получить код' });
const confirm = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Войти' });

test('a trunk eight becomes +7 right away without eating the next eight', async () => {
  const phone = openSms();
  const user = userEvent.setup();
  await user.type(phone, '8');
  expect(phone.value).toBe('+7');
  expect(phone.checkValidity()).toBe(false);
  await user.keyboard('8000000000');
  expect(phone.value).toBe('+78000000000');
  expect(phone.checkValidity()).toBe(true);
  await user.clear(phone);
  expect(phone.value).toBe('');
  await user.type(phone, '+78000000000');
  expect(phone.value).toBe('+78000000000');
  await user.clear(phone);
  await user.type(phone, '79990000000');
  expect(phone.value).toBe('+79990000000');
  expect(api).not.toHaveBeenCalled();
});

test.each(['8 (800) 000-00-00', '+7 800 000 00 00', '8000000000'])(
  'paste %s over the prefix without duplicating it',
  async (value) => {
    const phone = openSms();
    const user = userEvent.setup();
    await user.type(phone, '8');
    await user.paste(value);
    expect(phone.value).toBe('+78000000000');
    expect(api).not.toHaveBeenCalled();
  },
);

test('invalid SMS destination is rejected locally and the error clears on edit', async () => {
  const phone = openSms();
  phone.value = '+441234567890';
  fireEvent.click(request());
  expect((await screen.findByRole('alert')).textContent).toContain('+7');
  expect(api).not.toHaveBeenCalled();
  fireEvent.input(phone, { target: { value: '8' } });
  expect(screen.queryByRole('alert')).toBeNull();
});

async function submitCode(failure: ApiError) {
  vi.useFakeTimers();
  vi.mocked(api)
    .mockResolvedValueOnce({
      challengeId: 'test-challenge',
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      resendAfter: new Date(Date.now() + 60000).toISOString(),
    })
    .mockRejectedValueOnce(failure);
  const phone = openSms();
  // A phone autofill may be silent too.
  phone.value = '8 (999) 000-00-00';
  await act(async () => {
    fireEvent.click(request());
  });
  expect(api).toHaveBeenCalledWith(
    'v1/auth/staff-sign-in/sms',
    'POST',
    expect.objectContaining({ phone: '+79990000000' }),
    expect.anything(),
  );
  const input = screen.getByLabelText<HTMLInputElement>('Код из SMS');
  fireEvent.change(input, { target: { value: '000000' } });
  await act(async () => {
    fireEvent.click(confirm());
  });
  return input;
}

test('an SMS verification lock discards the old code and waits for a manual new request', async () => {
  await submitCode(new ApiError('limit', 429, 900, 'verification'));
  expect(screen.queryByLabelText('Код из SMS')).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(/Новый код.*\d\d:\d\d/);
  expect(screen.getByLabelText<HTMLInputElement>('Номер телефона').value).toBe(
    '+79990000000',
  );
  expect(request().disabled).toBe(true);
  fireEvent.click(screen.getByText('По почте'));
  expect(confirm().disabled).toBe(false);
  fireEvent.click(screen.getByText('По SMS'));
  expect(request().disabled).toBe(true);
  act(() => {
    vi.advanceTimersByTime(899999);
  });
  expect(request().disabled).toBe(true);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(request().disabled).toBe(false);
  expect(api).toHaveBeenCalledTimes(2);
});

test('generic throttling keeps a valid challenge without auto-submitting', async () => {
  const code = await submitCode(new ApiError('limit', 429, 20));
  expect(code.isConnected).toBe(true);
  expect(confirm().disabled).toBe(true);
  act(() => {
    vi.advanceTimersByTime(20000);
  });
  expect(confirm().disabled).toBe(false);
  expect(api).toHaveBeenCalledTimes(2);
  act(() => {
    vi.advanceTimersByTime(580000);
  });
  expect(screen.queryByLabelText('Код из SMS')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('истёк');
  const resend = () =>
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Получить новый код',
    });
  expect(resend().disabled).toBe(false);
  const number = screen.getByLabelText('Номер телефона');
  fireEvent.change(number, { target: { value: '89990000001' } });
  expect(request().disabled).toBe(false);
  fireEvent.change(number, { target: { value: '89990000000' } });
  expect(resend().disabled).toBe(false);
  fireEvent.click(screen.getByText('По почте'));
  fireEvent.click(screen.getByText('По SMS'));
  expect(request().disabled).toBe(false);
});

test('ordinary code rejection offers correction without inventing a lock', async () => {
  const code = await submitCode(new ApiError('invalid', 401));
  expect(screen.getByRole('alert').textContent).toContain('Проверьте код');
  fireEvent.input(code, { target: { value: '111111' } });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(confirm().disabled).toBe(false);
});

test('returning to the number respects the next SMS time and lets the user correct a typo', async () => {
  await submitCode(new ApiError('invalid', 401));
  fireEvent.click(screen.getByText('Назад'));
  expect(request().disabled).toBe(true);
  const phone = screen.getByLabelText('Номер телефона');
  fireEvent.change(phone, { target: { value: '+79990000001' } });
  expect(request().disabled).toBe(false);
  fireEvent.change(phone, { target: { value: '+79990000000' } });
  expect(request().disabled).toBe(true);
  act(() => {
    vi.advanceTimersByTime(60000);
  });
  expect(request().disabled).toBe(false);
  expect(api).toHaveBeenCalledTimes(2);
});

test('an unknown retry duration never invents an expiry time or submits again', async () => {
  await submitCode(new ApiError('limit', 429));
  expect(screen.getByRole('alert').textContent).toBe(
    'Слишком много запросов. Попробуйте позже.',
  );
  expect(api).toHaveBeenCalledTimes(2);
});
