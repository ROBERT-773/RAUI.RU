import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { api, ApiError } from '../lib/client';
import AccountEmailOtp from './account-email-otp';
import { AccountSecurity, ContactCard } from './account-security';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('empty contact cards identify the missing address or phone correctly', () => {
  const empty = {
    inline: false,
    value: null,
    verified: '2026-12-01T10:00:00Z',
    busy: false,
  };
  render(
    <>
      <ContactCard {...empty} channel="email">
        Подтвердить почту
      </ContactCard>
      <ContactCard {...empty} channel="phone">
        Подтвердить номер
      </ContactCard>
    </>,
  );
  expect(screen.getByText('Почта не указана')).toBeTruthy();
  expect(screen.getByText('Номер не указан')).toBeTruthy();
  expect(screen.queryByText('Подтверждён')).toBeNull();
  expect(screen.queryByText(/Дата подтверждения/)).toBeNull();
});

test('email challenge is sent only on request, retries wait, and an invalid code never marks the email verified', async () => {
  const confirmed = vi.fn().mockResolvedValue(undefined);
  vi.mocked(api).mockImplementation(async (path, method, body) => {
    if (path.endsWith('/capabilities')) return { otpAvailable: true };
    if (path.endsWith('/otp'))
      return {
        challengeId: 'a',
        resendAfter: new Date(Date.now() + 60000).toISOString(),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      };
    if ((body as { code: string }).code !== '001234')
      throw new ApiError('bad', 400);
    return { verified: true };
  });
  render(
    <AccountEmailOtp
      id="owner"
      email="address@example.test"
      fallback={null}
      expired={vi.fn()}
      confirmed={confirmed}
    />,
  );
  const send = await screen.findByRole('button', { name: 'Отправить код' });
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(send);
  const field = await screen.findByLabelText('Код из письма');
  expect(screen.getByRole('timer').textContent).toMatch(/через \d+:\d\d/);
  expect(api).toHaveBeenCalledWith(
    'v1/auth/verification/email/otp',
    'POST',
    { expectedUserId: 'owner' },
    { idempotencyKey: expect.any(String) },
  );
  fireEvent.change(field, { target: { value: '000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить почту' }));
  await screen.findByRole('alert');
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(confirmed).not.toHaveBeenCalled();
  fireEvent.paste(field, { clipboardData: { getData: () => '001 234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить почту' }));
  await waitFor(() => expect(confirmed).toHaveBeenCalledTimes(1));
});

test('logout requires confirmation and retries on failure without pretending to have signed out', async () => {
  const expired = vi.fn();
  vi.mocked(api)
    .mockResolvedValueOnce({
      current: true,
      ip: null,
      device: null,
      created_at: '2026-11-20T10:00:00Z',
    })
    .mockRejectedValueOnce(new ApiError('retry', 503))
    .mockResolvedValueOnce({ ok: true });
  render(<AccountSecurity onSessionExpired={expired} />);
  await screen.findByText('IP не записан');
  const open = () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Выйти со всех устройств' }),
    );
  open();
  fireEvent.click(screen.getByText('Отмена'));
  expect(api).toHaveBeenCalledTimes(1);
  open();
  fireEvent.click(screen.getByText('Выйти везде'));
  await screen.findByRole('alert');
  expect(expired).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Выйти везде'));
  await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
  expect(api).toHaveBeenLastCalledWith('v1/auth/logout-all', 'POST');
});
test('existing contact keeps its real date and the editor opens inside the settings dialog', () => {
  render(
    <ContactCard
      inline={false}
      channel="email"
      verified="2026-11-02T10:00:00Z"
      value="agent@example.test"
      busy={false}
    >
      Смена почты
    </ContactCard>,
  );
  const region = screen.getByRole('region', { name: 'Подтверждение email' });
  expect(within(region).getByText('Подтверждён')).toBeTruthy();
  expect(region.querySelector('time')?.textContent).toBe('02.11.2026');
  expect(region.querySelector('time')?.dateTime).toBe('2026-11-02T10:00:00Z');
  fireEvent.click(screen.getByText('Изменить почту'));
  expect(screen.getByRole('dialog').textContent).toContain('Смена почты');
  fireEvent.click(screen.getByLabelText('Закрыть'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
