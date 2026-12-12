import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import EarlyParticipant from './early-participant';
import AccountProfile from './account-profile';
vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
test('an early participant can claim benefits in their profile and see the saved result', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({ status: 'available' })
    .mockResolvedValueOnce({ status: 'confirmed' });
  render(<EarlyParticipant />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Закрепить льготы' }),
  );
  expect(
    await screen.findByText(
      /За вами закреплены бесплатное размещение и стартовые бонусы/,
    ),
  ).toBeTruthy();
  expect(api).toHaveBeenCalledWith('v1/account/early-participant', 'POST', {});
  expect(screen.queryByRole('button', { name: 'Закрепить льготы' })).toBeNull();
});
test('the approved user opens the ordinary profile and sees their confirmed grant', async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/auth/me')
      return {
        id: 'user',
        role: 'buyer',
        email: 'user@example.test',
        phone: '+79990000001',
        registration_approval_state: 'approved',
        email_verified_at: '2025-01-01',
        phone_verified_at: '2025-01-01',
      };
    if (path === 'v1/account/early-participant') return { status: 'confirmed' };
    return {};
  });
  render(<AccountProfile />);
  expect(
    await screen.findByRole('heading', { name: 'Раннее участие' }),
  ).toBeTruthy();
  expect(await screen.findByText(/За вами закреплены/)).toBeTruthy();
});
test('checking the saved state recovers from a lost reply without submitting again', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({ status: 'available' })
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce({ status: 'confirmed' });
  render(<EarlyParticipant />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Закрепить льготы' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Проверить ещё раз' }),
  );
  expect(await screen.findByText(/За вами закреплены/)).toBeTruthy();
  expect(
    vi.mocked(api).mock.calls.filter((call) => call[1] === 'POST'),
  ).toHaveLength(1);
});
