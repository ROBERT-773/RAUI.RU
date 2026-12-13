import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../lib/client';
import {
  useCabinetDashboard,
  useCabinetDrawerData,
  type DashboardResource,
} from './use-cabinet-dashboard';

vi.mock('../lib/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/client')>();
  return { ...actual, api: vi.fn() };
});

const organizationId = 'c0dd48e8-e4f7-446b-befb-5d600f41e717';

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('waits for the existing agency resource and never claims organization daily leads', async () => {
  const daily = Array.from({ length: 14 }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    views: 10,
    reveals: 2,
    placements: 7,
  }));
  const activityPath = `v1/organizations/${organizationId}/activity?period=14&offset=0`;
  vi.mocked(api).mockImplementation(async (path) => {
    switch (path) {
      case 'v1/listings/summary':
        return { active: 3, drafts: 1, needsAction: 2 };
      case 'v1/account/clients/work?status=new&limit=3':
        return { items: [] };
      case activityPath:
        return { daily };
      default:
        throw new Error('Unexpected request: ' + path);
    }
  });
  const { result, rerender } = renderHook(
    ({
      organization,
    }: {
      organization: DashboardResource<{ id: string; name: string }>;
    }) =>
      useCabinetDashboard({
        role: 'agency',
        userId: 'account-a',
        organization,
      }),
    { initialProps: { organization: { state: 'loading' } } },
  );

  expect(result.current.series.state).toBe('loading');
  expect(vi.mocked(api)).not.toHaveBeenCalledWith('v1/organizations');
  expect(vi.mocked(api)).not.toHaveBeenCalledWith(activityPath);

  rerender({
    organization: {
      state: 'ready',
      data: { id: organizationId, name: 'Фарватер' },
    },
  });
  await waitFor(() => expect(result.current.series.state).toBe('ready'));
  expect(result.current.organizationName).toBe('Фарватер');
  expect(result.current.series).toEqual({
    state: 'ready',
    data: daily.map(({ date, views, reveals }) => ({
      date,
      views,
      contactOpens: reveals,
      leads: null,
    })),
  });
  expect(vi.mocked(api)).not.toHaveBeenCalledWith('v1/organizations');
});

it('hides the old account inventory immediately when the user changes', async () => {
  let releaseNext: (data: unknown) => void = () => {};
  vi.mocked(api)
    .mockResolvedValueOnce({ active: 7, drafts: 2, needsAction: 1 })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseNext = resolve;
        }),
    );
  const { result, rerender } = renderHook(
    ({ userId }) => useCabinetDashboard({ role: 'owner', userId }),
    { initialProps: { userId: 'account-a' } },
  );
  await waitFor(() => expect(result.current.inventory.state).toBe('ready'));
  expect(result.current.clients.state).toBe('unavailable');
  expect(result.current.series.state).toBe('unavailable');
  expect(vi.mocked(api)).toHaveBeenCalledExactlyOnceWith('v1/listings/summary');

  rerender({ userId: 'account-b' });
  expect(result.current.inventory).toEqual({ state: 'loading' });
  await act(async () => releaseNext({ active: 0, drafts: 0, needsAction: 0 }));
  expect(result.current.inventory).toEqual({
    state: 'ready',
    data: { active: 0, drafts: 0, attention: 0 },
  });
});

it('loads only the open drawer and leaves private employee contacts out of the result', async () => {
  vi.mocked(api).mockResolvedValue([
    {
      user_id: 'employee-one',
      display_name: 'Пользователь',
      first_name: 'Ирина',
      last_name: 'Вереск',
      role: 'member',
      active: true,
      work_email: 'private@example.test',
    },
  ]);
  const { result, rerender } = renderHook(
    ({ kind }: { kind: 'offices' | 'employees' | null }) =>
      useCabinetDrawerData({ kind, organizationId, userId: 'account-a' }),
    { initialProps: { kind: null as 'offices' | 'employees' | null } },
  );
  expect(vi.mocked(api)).not.toHaveBeenCalled();

  rerender({ kind: 'employees' });
  await waitFor(() => expect(result.current.employees.state).toBe('ready'));
  expect(vi.mocked(api)).toHaveBeenCalledExactlyOnceWith(
    `v1/organizations/${organizationId}/members`,
  );
  expect(result.current.offices.state).toBe('unavailable');
  expect(result.current.employees).toEqual({
    state: 'ready',
    data: [
      {
        id: 'employee-one',
        name: 'Ирина Вереск',
        role: 'Сотрудник',
        status: 'Активен',
      },
    ],
  });
});
