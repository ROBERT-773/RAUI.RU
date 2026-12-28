import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../../lib/client';
import { StaffPortal, StaffWorkArea } from './staff-workspace';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/moderation',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../../lib/client', async (original) => ({
  ...(await original<typeof import('../../lib/client')>()),
  api: vi.fn(),
}));
afterEach(cleanup);

test.each(['same user', 'new user', 'forbidden'])(
  'moderation confirmation survives an overlapping refresh only for the original user (%s)',
  async (session) => {
    const row = {
      id: 'review',
      listing_id: 'listing',
      listing_version: 1,
      title: 'Квартира',
      created_at: '2026-12-28T12:00:00Z',
    };
    let identity = 'first';
    let approved = false;
    const finish: (() => void)[] = [];
    vi.mocked(api).mockImplementation(async (path, method) => {
      if (path === 'v1/auth/staff-totp/status') return { required: false };
      if (path === 'v1/auth/me') {
        if (identity === 'forbidden') throw new ApiError('Forbidden', 403);
        return {
          id: identity,
          role: 'admin',
          active: true,
          email: identity + '@example.test',
          registration_approval_state: 'approved',
        };
      }
      if (path === 'v1/admin/support?view=desk') return { items: [] };
      if (path === 'v1/admin/overview') {
        if (approved)
          await new Promise<void>((resolve) => finish.push(resolve));
        return {};
      }
      if (path === 'v1/admin/moderation?limit=100')
        return approved ? [] : [row];
      if (path === 'v1/admin/moderation/review/materials')
        return {
          caseId: row.id,
          listingVersion: 1,
          canDecide: true,
          listing: { id: row.listing_id, version: 1, title: row.title },
          property: {},
          media: [],
        };
      if (path === 'v1/admin/moderation/review/decision' && method === 'POST') {
        approved = true;
        return { listingId: row.listing_id, status: 'published' };
      }
      throw new Error('Unexpected desk request');
    });
    render(
      <StaffPortal>
        <StaffWorkArea />
      </StaffPortal>,
    );
    const approve = await screen.findByRole('button', { name: 'Одобрить' });
    await act(async () => {
      fireEvent.click(approve);
    });
    expect(finish).toHaveLength(1);
    // A focus refresh starts before the decision's overview returns.
    if (session === 'new user') identity = 'second';
    if (session === 'forbidden') identity = 'forbidden';
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      finish.shift()!();
    });
    if (session === 'forbidden') {
      expect(screen.getByText(/Доступ изменился/).getAttribute('role')).toBe(
        'status',
      );
      identity = 'first';
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
    }
    expect(finish).toHaveLength(1);
    await act(async () => {
      finish.shift()!();
    });
    expect(screen.getByText('В очереди пока нет объявлений')).toBeTruthy();
    const message = 'Проверка завершена';
    if (session === 'same user')
      expect(screen.getByText(message).getAttribute('role')).toBe('status');
    else expect(screen.queryByText(message)).toBeNull();
  },
);
