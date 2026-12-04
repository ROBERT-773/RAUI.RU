import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ConfirmEmail from './confirm-email';
import { api, ApiError } from '../lib/client';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/');
});
const token = 'c'.repeat(43);
test('opening a link hides the secret and waits for the owner to confirm', async () => {
  window.history.replaceState(null, '', '/account/verify-email#token=' + token);
  vi.mocked(api).mockResolvedValue({ ok: true });
  render(<ConfirmEmail />);
  const confirm = await screen.findByRole('button', {
    name: 'Подтвердить email',
  });
  expect(location.hash).toBe('');
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await screen.findByText('Email подтверждён.');
  expect(api).toHaveBeenCalledOnce();
  expect(api).toHaveBeenCalledWith(
    'v1/auth/verification/email/confirm',
    'POST',
    { token },
  );
});
test('expired link opens the cabinet for another request', async () => {
  window.history.replaceState(null, '', '/account/verify-email#token=' + token);
  vi.mocked(api).mockRejectedValue(new ApiError('Expired', 400));
  render(<ConfirmEmail />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Подтвердить email' }),
  );
  expect(
    (
      await screen.findByRole('link', {
        name: 'Запросить новую ссылку в кабинете',
      })
    ).getAttribute('href'),
  ).toBe('/account?section=contacts#verify-email');
  expect(
    screen.queryByRole('button', { name: 'Подтвердить email' }),
  ).toBeNull();
});
