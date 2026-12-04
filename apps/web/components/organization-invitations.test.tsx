import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { api } from '../lib/client';
import OrganizationInvitations, {
  InvitationCode,
} from './organization-invitations';
import AgencyMembers from './agency-members';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const org = '22222222-2222-4222-8222-222222222222';
const guest = '33333333-3333-4333-8333-333333333333';
const sent = 'v1/organizations/' + org + '/invitations';
const inbox = 'v1/me/organization-invitations';
const member = {
  id: 'invite-1',
  organizationId: org,
  organizationName: 'Маяк',
  userId: guest,
  role: 'member',
};

test('the owner issues a pending invitation, sees its role, and revokes it without granting membership', async () => {
  let pending: (typeof member)[] = [];
  vi.mocked(api).mockImplementation(async (path, method, body) => {
    if (path.endsWith('/members')) return [];
    if (path === sent && !method) return { items: pending, nextCursor: null };
    if (path === sent && method === 'POST') {
      expect(body).toEqual({ userId: guest, role: 'admin' });
      pending = [{ ...member, role: 'admin' }];
      return { id: member.id, status: 'pending' };
    }
    if (path === sent + '/invite-1/revoke' && method === 'POST') {
      pending = [];
      return { status: 'revoked' };
    }
    throw new Error('Unexpected request ' + path);
  });
  render(<AgencyMembers agencyId={org} userId="owner" role="owner" />);
  const form = await screen.findByRole('region', {
    name: 'Исходящие приглашения',
  });
  await within(form).findByText('Ожидающих приглашений нет.');
  fireEvent.change(within(form).getByLabelText('Код пользователя'), {
    target: { value: guest },
  });
  fireEvent.change(within(form).getByLabelText('Роль в организации'), {
    target: { value: 'admin' },
  });
  fireEvent.click(
    within(form).getByRole('button', { name: 'Пригласить сотрудника' }),
  );
  const row = await within(form).findByRole('listitem');
  expect(row.textContent).toContain('Администратор');
  expect(screen.queryByRole('button', { name: 'Отключить доступ' })).toBeNull();
  fireEvent.click(within(row).getByRole('button', { name: 'Отозвать' }));
  expect(await within(form).findByText('Приглашение отозвано.')).toBeTruthy();
  expect(within(form).queryByRole('listitem')).toBeNull();
});

test('recipient paginates invitations, declines one, and joins only the organization they accepted', async () => {
  const joined = vi.fn();
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (path === inbox && !method)
      return { items: [member], nextCursor: guest };
    if (path === inbox + '?before=' + guest)
      return {
        items: [
          {
            ...member,
            id: 'invite-2',
            organizationName: 'Парус',
            organizationId: 'org-2',
          },
        ],
        nextCursor: null,
      };
    if (
      method === 'POST' &&
      [inbox + '/invite-1/decline', inbox + '/invite-2/accept'].includes(path)
    )
      return { status: 'ok' };
    throw new Error('Unexpected request ' + path);
  });
  render(<OrganizationInvitations onAccepted={joined} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Показать ещё' }));
  await screen.findByText(/Парус/);
  const rows = screen.getAllByRole('listitem');
  fireEvent.click(within(rows[0]!).getByText('Отклонить'));
  await screen.findByText('Приглашение отклонено.');
  expect(joined).not.toHaveBeenCalled();
  fireEvent.click(within(rows[1]!).getByText('Принять'));
  await waitFor(() => expect(joined).toHaveBeenCalledWith('org-2'));
  expect(
    await screen.findByText('Вы вступили в организацию «Парус».'),
  ).toBeTruthy();
  expect(screen.queryByRole('listitem')).toBeNull();
});

test('organization admins can invite members; inactive accounts require a new invitation', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith('/members')
      ? [
          {
            user_id: guest,
            role: 'member',
            display_name: 'Гость',
            active: false,
          },
        ]
      : { items: [{ ...member, role: 'admin' }], nextCursor: null },
  );
  render(<AgencyMembers agencyId={org} userId="admin" role="admin" />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Бывшие 1' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Пригласить снова' }),
  );
  expect(
    (screen.getByLabelText('Код пользователя') as HTMLInputElement).value,
  ).toBe(guest);
  expect(screen.queryByLabelText('Роль в организации')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Отозвать' })).toBeNull();
  expect(vi.mocked(api).mock.calls.every(([, method]) => !method)).toBe(true);
});

test('member code copies the private invitation identifier', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  try {
    render(<InvitationCode userId={guest} />);
    fireEvent.click(screen.getByText('Мой код для приглашения в организацию'));
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать код' }));
    expect(await screen.findByText('Код скопирован.')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(guest);
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

test('invitation instructions can be shared manually without contacting the user or issuing an invitation', async () => {
  vi.mocked(api).mockResolvedValue({ items: [], nextCursor: null });
  render(
    <OrganizationInvitations
      organizationId={org}
      owner={true}
      activeIds={[]}
      target={null}
    />,
  );
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = vi
    .fn()
    .mockRejectedValue(new Error('Clipboard unavailable'));
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  try {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Скопировать инструкцию для сотрудника',
      }),
    );
    const instruction = (await screen.findByLabelText(
      'Инструкция для сотрудника',
    )) as HTMLTextAreaElement;
    expect(instruction.value).toContain(
      window.location.origin + '/account?section=organizations',
    );
    expect(instruction.value).toContain('Принять');
    expect(instruction.value).not.toContain(org);
    expect(vi.mocked(api).mock.calls.every(([, method]) => !method)).toBe(true);
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
