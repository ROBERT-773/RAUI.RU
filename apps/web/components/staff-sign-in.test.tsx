import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import StaffSignIn from './staff-sign-in';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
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
