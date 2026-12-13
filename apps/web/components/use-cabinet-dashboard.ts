'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';

export type DashboardResource<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'unavailable'; message: string }
  | { state: 'error'; retry: () => void };

export type CabinetInventory = {
  active: number;
  drafts: number;
  attention: number;
};
export type CabinetDashboardDay = {
  date: string;
  views: number | null;
  contactOpens: number | null;
  leads: number | null;
};
export type CabinetClient = {
  id: string;
  name: string;
  listing: string | null;
};
export type CabinetOffice = {
  id: string;
  name: string;
  address: string | null;
  meta?: string;
};
export type CabinetEmployee = {
  id: string;
  name: string;
  role: string;
  status: string;
};

type CabinetRole = 'agency' | 'agent' | 'owner';
type ActiveOrganization = { id: string; name: string };
type RequestResult<T> =
  | { state: 'ready'; data: T }
  | { state: 'unavailable'; message: string }
  | { state: 'error' };

const organizationUnavailable = 'Выберите действующее агентство.';
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function unavailable(message: string) {
  return { state: 'unavailable' as const, message };
}

function useResource<T>(
  scope: string,
  path: string | undefined,
  parse: (value: unknown) => T,
  unavailableMessage: string,
): DashboardResource<T> {
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    key: string;
    result: RequestResult<T>;
  }>();
  const key = scope && path ? JSON.stringify([scope, path, attempt]) : '';
  const loadedKey = response?.key;

  useEffect(() => {
    if (!key || !path || loadedKey === key) return;
    let active = true;

    void api<unknown>(path)
      .then(parse)
      .then((data) => {
        if (active) setResponse({ key, result: { state: 'ready', data } });
      })
      .catch((failure) => {
        if (!active) return;
        const result =
          failure instanceof ApiError && failure.status === 401
            ? unavailable('Войдите в аккаунт, чтобы увидеть данные.')
            : failure instanceof ApiError && failure.status === 403
              ? unavailable('У вашего аккаунта нет доступа к этим данным.')
              : { state: 'error' as const };
        setResponse({ key, result });
      });

    return () => {
      active = false;
    };
  }, [key, path, parse, loadedKey]);

  if (!key) return unavailable(unavailableMessage);
  if (response?.key !== key) return { state: 'loading' };
  if (response.result.state === 'error')
    return { state: 'error', retry: () => setAttempt((value) => value + 1) };
  return response.result;
}

function readRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid dashboard response');
  return value as Record<string, unknown>;
}

function readText(value: unknown) {
  if (typeof value !== 'string' || !value.trim())
    throw new Error('Invalid dashboard text');
  return value;
}

function readNullableText(value: unknown) {
  if (value === null) return null;
  return readText(value);
}

function readCount(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid dashboard count');
  return value;
}

function readOptionalCount(value: unknown) {
  return value == null ? null : readCount(value);
}

function readRows<T>(value: unknown, select: (row: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error('Invalid dashboard rows');
  return value.map(select);
}

function readInventory(value: unknown): CabinetInventory {
  const { active, drafts, needsAction } = readRecord(value);
  return {
    active: readCount(active),
    drafts: readCount(drafts),
    attention: readCount(needsAction),
  };
}

function readSeries(value: unknown, personal: boolean): CabinetDashboardDay[] {
  const { daily } = readRecord(value);
  const days = readRows(daily, (row) => {
    const data = readRecord(row);
    const date = readText(data.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))
      throw new Error('Invalid dashboard date');
    return {
      date,
      views: readOptionalCount(data.views),
      contactOpens: readOptionalCount(data.reveals),
      leads: personal ? readOptionalCount(data.leads) : null,
    };
  });
  if (
    days.length !== 14 ||
    days.some(
      (point, index) => index > 0 && point.date <= days[index - 1]!.date,
    )
  )
    throw new Error('Invalid dashboard series');
  return days;
}

const readPersonalSeries = (value: unknown) => readSeries(value, true);
const readOrganizationSeries = (value: unknown) => readSeries(value, false);

function readClients(value: unknown): CabinetClient[] {
  return readRows(readRecord(value).items, (row) => {
    const { id, display_name, listing_title } = readRecord(row);
    return {
      id: readText(id),
      name: readText(display_name),
      listing: readNullableText(listing_title),
    };
  });
}

function readOffices(value: unknown): CabinetOffice[] {
  return readRows(readRecord(value).offices, (row) => {
    const { id, name, address } = readRecord(row);
    return {
      id: readText(id),
      name: readText(name),
      address: readNullableText(address),
    };
  });
}

const employeeRoles: Readonly<Record<string, string>> = {
  owner: 'Владелец',
  admin: 'Администратор',
  member: 'Сотрудник',
};

function readEmployees(value: unknown): CabinetEmployee[] {
  return readRows(value, (row) => {
    const data = readRecord(row);
    const name = [data.first_name, data.last_name]
      .filter((part): part is string => typeof part === 'string')
      .join(' ')
      .trim();
    if (typeof data.active !== 'boolean')
      throw new Error('Invalid membership status');
    return {
      id: readText(data.user_id),
      name: name || readText(data.display_name),
      role: employeeRoles[readText(data.role)] ?? 'Сотрудник',
      status: data.active ? 'Активен' : 'Неактивен',
    };
  });
}

export function useCabinetDashboard({
  role,
  userId,
  organizationId,
  organization: providedOrganization,
}: {
  role: CabinetRole;
  userId: string;
  organizationId?: string | undefined;
  organization?: DashboardResource<ActiveOrganization> | undefined;
}) {
  const scope = userId ? JSON.stringify([userId, role]) : '';
  const explicitOrganization =
    role !== 'owner' && organizationId && idPattern.test(organizationId)
      ? organizationId
      : undefined;
  const selectOrganization = useCallback(
    (value: unknown): ActiveOrganization | null => {
      const agencies = readRows(value, readRecord).filter(
        ({ id, kind, active, membership_active }) =>
          typeof id === 'string' &&
          idPattern.test(id) &&
          kind === 'agency' &&
          active === true &&
          membership_active === true,
      );
      let remembered = '';
      try {
        remembered = sessionStorage.getItem('raui-org-' + userId) ?? '';
      } catch {
        // The first active agency remains available without browser storage.
      }
      const selected =
        agencies.find(({ id }) => id === remembered) ?? agencies[0];
      return selected
        ? { id: readText(selected.id), name: readText(selected.name) }
        : null;
    },
    [userId],
  );
  const discoveredOrganization = useResource(
    scope,
    role === 'agency' && !providedOrganization && !organizationId
      ? 'v1/organizations'
      : undefined,
    selectOrganization,
    organizationUnavailable,
  );
  const organization = providedOrganization ?? discoveredOrganization;
  const selectedOrganization =
    organization.state === 'ready' &&
    organization.data &&
    idPattern.test(organization.data.id)
      ? organization.data
      : null;
  const selectedId =
    scope && role !== 'owner'
      ? providedOrganization
        ? selectedOrganization?.id
        : (explicitOrganization ?? selectedOrganization?.id)
      : undefined;
  const inventory = useResource(
    scope,
    'v1/listings/summary',
    readInventory,
    'Объявления недоступны.',
  );
  const analytics = useResource(
    scope,
    role === 'agent'
      ? 'v1/listings/personal-stats'
      : role === 'agency' && selectedId
        ? `v1/organizations/${selectedId}/activity?period=14&offset=0`
        : undefined,
    role === 'agent' ? readPersonalSeries : readOrganizationSeries,
    role === 'agency' ? organizationUnavailable : 'Аналитика недоступна.',
  );
  const series: DashboardResource<CabinetDashboardDay[]> =
    scope && role === 'agency' && !selectedId && organization.state !== 'ready'
      ? organization
      : analytics;
  const clients = useResource(
    scope,
    role === 'agency' || role === 'agent'
      ? 'v1/account/clients/work?status=new&limit=3'
      : undefined,
    readClients,
    'Работа с клиентами доступна агентствам и агентам.',
  );

  return {
    inventory,
    series,
    clients,
    organizationName: selectedId ? selectedOrganization?.name : undefined,
    organizationId: selectedId,
    teamAvailable: Boolean(scope && selectedId),
  };
}

export function useCabinetDrawerData({
  kind,
  organizationId,
  userId,
}: {
  kind: 'offices' | 'employees' | null;
  organizationId?: string | undefined;
  userId: string;
}) {
  const organization =
    organizationId && idPattern.test(organizationId)
      ? `v1/organizations/${organizationId}`
      : undefined;
  const offices = useResource(
    userId,
    kind === 'offices' && organization
      ? `${organization}/workspace`
      : undefined,
    readOffices,
    organizationUnavailable,
  );
  const employees = useResource(
    userId,
    kind === 'employees' && organization
      ? `${organization}/members`
      : undefined,
    readEmployees,
    organizationUnavailable,
  );

  return { offices, employees };
}
