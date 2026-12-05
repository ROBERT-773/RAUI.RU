import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { api, ApiError } from '../lib/client';
import RegistrationApprovals from './registration-approvals';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
const item = {
  id: 'request-1',
  user_id: 'user-1',
  public_id: '42',
  display_name: 'Заявитель',
  role: 'owner',
  email_verified_at: 'today',
  phone_verified_at: 'today',
  requested_at: '2026-10-08',
};
const detail = {
  ...item,
  email: 'user@example.test',
  phone: '+79990000000',
  state: 'pending',
  reason: null,
  resolved_at: null,
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function setup(
  fail = false,
  verified = true,
  overrides: { active?: boolean; state?: string; reason?: string } = {},
) {
  vi.mocked(api).mockImplementation(async (path, method, body) => {
    if (method === 'POST') {
      if (fail) throw new Error('Forbidden');
      const { decision, reason } = body as { decision: string; reason: string };
      return {
        id: item.id,
        user_id: item.user_id,
        state: decision === 'approve' ? 'approved' : 'rejected',
        reason,
        resolved_at: 'today',
      };
    }
    if (path.endsWith(item.id))
      return {
        ...detail,
        phone_verified_at: verified ? 'today' : null,
        ...overrides,
      };
    return { items: [item], cursor: null };
  });
  render(<RegistrationApprovals />);
}
async function open() {
  fireEvent.click(
    await screen.findByRole('button', { name: /Открыть заявку.*Заявитель/ }),
  );
  await screen.findByText('user@example.test');
}
async function prepare() {
  await open();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Проверено вручную' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
}
test('decision requires contact verification, reason and explicit confirmation', async () => {
  setup();
  await open();
  expect(
    (screen.getByRole('button', { name: 'Одобрить' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Проверено вручную' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Одобрить' }));
  expect(vi.mocked(api).mock.calls.some((call) => call[1] === 'POST')).toBe(
    false,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByText('Решение сохранено.');
  expect(api).toHaveBeenCalledWith(
    'v1/admin/registration-approvals/request-1/decision',
    'POST',
    { decision: 'approve', reason: 'Проверено вручную' },
    { idempotencyKey: expect.any(String) },
  );
});
test('unverified phone prevents approval but allows reasoned rejection', async () => {
  setup(false, false);
  await open();
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: 'Проверено вручную' },
  });
  expect(
    (screen.getByRole('button', { name: 'Одобрить' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    (screen.getByRole('button', { name: 'Отклонить' }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});
test('a deactivated applicant with verified contacts can only be rejected', async () => {
  setup(false, true, { active: false });
  await open();
  const reason = 'Учётная запись деактивирована';
  fireEvent.change(screen.getByLabelText('Причина решения'), {
    target: { value: reason },
  });

  const approve = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Одобрить',
  });
  expect(approve.disabled).toBe(true);
  expect(screen.getByText('Учётная запись деактивирована.')).toBeTruthy();
  expect(screen.getByText('Решение по регистрации: На проверке.')).toBeTruthy();
  expect(
    screen.getByText('Email: подтверждён. Телефон: подтверждён.'),
  ).toBeTruthy();
  fireEvent.click(approve);
  expect(
    screen.queryByRole('group', { name: 'Подтверждение решения' }),
  ).toBeNull();
  expect(vi.mocked(api).mock.calls.some((call) => call[1] === 'POST')).toBe(
    false,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByText('Решение сохранено.');
  expect(api).toHaveBeenCalledWith(
    'v1/admin/registration-approvals/request-1/decision',
    'POST',
    { decision: 'reject', reason },
    { idempotencyKey: expect.any(String) },
  );
});

test('registration details show the resolved decision separately from deactivation', async () => {
  setup(false, true, { active: false, state: 'rejected', reason: 'Проверено' });
  await open();
  expect(screen.getByText('Учётная запись деактивирована.')).toBeTruthy();
  expect(screen.getByText('Решение по регистрации: Отклонена.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Одобрить' })).toBeNull();
});

test('denied decision reports no success and retains exact retry payload/key', async () => {
  setup(true);
  await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByRole('alert');
  const first = vi.mocked(api).mock.calls.find((call) => call[1] === 'POST');
  expect(screen.queryByText('Решение сохранено.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await waitFor(() =>
    expect(
      vi.mocked(api).mock.calls.filter((call) => call[1] === 'POST'),
    ).toHaveLength(2),
  );
  expect(
    vi.mocked(api).mock.calls.filter((call) => call[1] === 'POST')[1],
  ).toEqual(first);
});
test('queue denial reveals no applicant contacts or decisions', async () => {
  vi.mocked(api).mockRejectedValue(new Error('Forbidden'));
  render(<RegistrationApprovals />);
  await screen.findByRole('alert');
  expect(screen.queryByLabelText('Причина решения')).toBeNull();
  expect(screen.queryByText('user@example.test')).toBeNull();
});
test('pagination encodes opaque cursor and appends applicants', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.includes('?after=')
      ? {
          items: [{ ...item, id: 'request-2', display_name: 'Следующий' }],
          cursor: null,
        }
      : { items: [item], cursor: 'opaque+/=' },
  );
  render(<RegistrationApprovals />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Загрузить ещё заявки' }),
  );
  await screen.findByRole('button', { name: /Следующий/ });
  expect(api).toHaveBeenCalledWith(
    'v1/admin/registration-approvals?after=opaque%2B%2F%3D',
  );
});
test('late earlier applicant details cannot replace current selection', async () => {
  let resolveFirst: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith('request-1'))
      return new Promise((resolve) => {
        resolveFirst = resolve;
      });
    if (path.endsWith('request-2'))
      return { ...detail, id: 'request-2', email: 'current@example.test' };
    return {
      items: [item, { ...item, id: 'request-2', display_name: 'Следующий' }],
      cursor: null,
    };
  });
  render(<RegistrationApprovals />);
  fireEvent.click(await screen.findByRole('button', { name: /Заявитель/ }));
  fireEvent.click(screen.getByRole('button', { name: /Следующий/ }));
  await screen.findByText('current@example.test');
  resolveFirst(detail);
  await waitFor(() =>
    expect(screen.queryByText('user@example.test')).toBeNull(),
  );
});

test('session expiry while confirming registration hides contact details and offers sign-in', async () => {
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST') throw new ApiError('Unauthorized', 401);
    if (path.endsWith(item.id)) return detail;
    return { items: [item], cursor: null };
  });
  render(<RegistrationApprovals />);
  await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  const link = await screen.findByRole('link', { name: 'Войти снова' });
  expect(link.getAttribute('href')).toBe('/account');
  expect(screen.queryByText('user@example.test')).toBeNull();
  expect(screen.queryByRole('button', { name: /Открыть заявку/ })).toBeNull();
  expect(screen.queryByText('Решение сохранено.')).toBeNull();
});
test.each([401, 403])(
  'opening registration details with status %i clears the queue',
  async (status) => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith(item.id))
        throw new ApiError('Access unavailable', status);
      return { items: [item], cursor: null };
    });
    render(<RegistrationApprovals />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Открыть заявку/ }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Проверьте вход и права.',
    );
    expect(screen.queryByRole('button', { name: /Открыть заявку/ })).toBeNull();
    expect(screen.queryByText('user@example.test')).toBeNull();
    expect(Boolean(screen.queryByRole('link', { name: 'Войти снова' }))).toBe(
      status === 401,
    );
  },
);
test('success remains honest when queue refresh fails and can reload', async () => {
  let queueCalls = 0;
  const other = { ...item, id: 'request-2', display_name: 'Следующий' };
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST')
      return { id: item.id, user_id: item.user_id, state: 'approved' };
    if (path.endsWith(item.id)) return detail;
    if (++queueCalls === 2) throw new Error('Network');
    return { items: queueCalls === 1 ? [item, other] : [other], cursor: null };
  });
  render(<RegistrationApprovals />);
  await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  await screen.findByText('Решение сохранено.');
  await screen.findByRole('alert');
  expect(
    screen.queryByRole('button', { name: /Открыть заявку.*Заявитель/ }),
  ).toBeNull();
  expect(
    screen.getByRole('button', { name: /Открыть заявку.*Следующий/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить очередь' }));
  await waitFor(() => expect(queueCalls).toBe(3));
  expect(screen.queryByRole('alert')).toBeNull();
});
test('pending decision disables navigation and cannot repeat dispatch', async () => {
  let resolveDecision: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST')
      return new Promise((resolve) => {
        resolveDecision = resolve;
      });
    if (path.endsWith(item.id)) return detail;
    return { items: [item], cursor: null };
  });
  render(<RegistrationApprovals />);
  await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  expect(
    (
      screen.getByRole('button', {
        name: /Открыть заявку/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole('button', {
        name: 'Подтвердить решение',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  resolveDecision({ id: item.id, user_id: item.user_id, state: 'approved' });
  await screen.findByText('Решение сохранено.');
});
test('unmounted decision cannot refresh queue or report a late success', async () => {
  let resolveDecision: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (method === 'POST')
      return new Promise((resolve) => {
        resolveDecision = resolve;
      });
    if (path.endsWith(item.id)) return detail;
    return { items: [item], cursor: null };
  });
  const rendered = render(<RegistrationApprovals />);
  await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить решение' }));
  rendered.unmount();
  resolveDecision({ id: item.id, user_id: item.user_id, state: 'approved' });
  await waitFor(() =>
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          (call) => call[0] === 'v1/admin/registration-approvals',
        ),
    ).toHaveLength(1),
  );
});
