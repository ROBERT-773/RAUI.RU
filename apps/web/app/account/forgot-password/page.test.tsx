import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../../../lib/client';
import {
  readPendingPasswordRecovery,
  writePendingPasswordRecovery,
} from '../../../lib/pending-password-recovery';
import { signInCapabilities } from '../../../lib/sign-in-capabilities';
import Page from './page';

vi.mock('../../../lib/sign-in-capabilities', () => ({
  signInCapabilities: vi.fn(),
}));
vi.mock('../../../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
});

test('offers an email link when only link delivery is available', async () => {
  vi.mocked(signInCapabilities).mockResolvedValue({
    smsAvailable: false,
    emailAvailable: false,
    resetLinkAvailable: true,
  });
  render(await Page({ searchParams: Promise.resolve({}) }));
  expect(screen.getByRole('button', { name: 'Отправить ссылку' })).toBeTruthy();
});

test('explains an unavailable service before asking for an email', async () => {
  vi.mocked(signInCapabilities).mockResolvedValue({
    smsAvailable: false,
    emailAvailable: false,
    resetLinkAvailable: false,
  });
  render(await Page({ searchParams: Promise.resolve({ mode: 'password' }) }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Вернуться ко входу' })
      .getAttribute('href'),
  ).toBe('/account');
});

test('an old link to recovery opens the code flow when only SMS is available', async () => {
  vi.mocked(signInCapabilities).mockResolvedValue({
    smsAvailable: true,
    emailAvailable: false,
    resetLinkAvailable: false,
  });
  render(await Page({ searchParams: Promise.resolve({ mode: 'password' }) }));
  expect(screen.getByRole('textbox', { name: /телефон/i })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Получить код' })).toBeTruthy();
});

test('resumes the confirmed delivery in the same tab and clears it on explicit close', async () => {
  const phone = '+79990000001';
  const challenge = {
    challengeId: '4aaa2857-997b-468a-b360-d4bf42fb3701',
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    resendAfter: new Date(Date.now() + 60_000).toISOString(),
  };
  vi.mocked(signInCapabilities).mockResolvedValue({
    smsAvailable: true,
    emailAvailable: false,
    resetLinkAvailable: false,
  });
  vi.mocked(api).mockResolvedValue(challenge);
  const page = await Page({ searchParams: Promise.resolve({}) });
  const firstView = render(page);
  fireEvent.change(screen.getByRole('textbox', { name: 'Телефон' }), {
    target: { value: phone },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  await screen.findByRole('dialog', { name: 'Подтверждение телефона' });
  const previous = readPendingPasswordRecovery();
  expect(previous).toMatchObject({ destination: phone, challenge });
  firstView.unmount();

  render(page);
  await screen.findByRole('dialog', { name: 'Подтверждение телефона' });
  expect(api).toHaveBeenCalledTimes(1);
  expect(readPendingPasswordRecovery()).toEqual(previous);

  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(readPendingPasswordRecovery()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  await screen.findByRole('dialog', { name: 'Подтверждение телефона' });
  expect(api).toHaveBeenCalledTimes(2);
  const [first, second] = vi.mocked(api).mock.calls;
  expect(second?.[3]?.idempotencyKey).not.toBe(first?.[3]?.idempotencyKey);
});

test('discards an expired receipt without sending a new code', async () => {
  vi.mocked(signInCapabilities).mockResolvedValue({
    smsAvailable: true,
    emailAvailable: false,
    resetLinkAvailable: false,
  });
  writePendingPasswordRecovery({
    channel: 'phone',
    destination: '+79990000001',
    browserKey: 'a'.repeat(43),
    challenge: {
      challengeId: '4aaa2857-997b-468a-b360-d4bf42fb3701',
      expiresAt: new Date(Date.now() - 1).toISOString(),
      resendAfter: new Date(Date.now() - 60_000).toISOString(),
    },
  });
  render(await Page({ searchParams: Promise.resolve({}) }));
  await waitFor(() => {
    expect(sessionStorage.getItem('raui.pendingPasswordRecovery')).toBeNull();
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(api).not.toHaveBeenCalled();
});
