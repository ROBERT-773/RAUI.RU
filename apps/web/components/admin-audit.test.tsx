import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import AdminAudit from './admin-audit';
vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const entityId = '11111111-1111-4111-8111-111111111111';
const event = {
  id: '1',
  action: 'moderation.decided',
  entityType: 'listing',
  entityId,
  system: false,
  createdAt: '2026-11-15T12:00:00Z',
};
test('filters by UUID, handles empty results and restores the full journal', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce([event])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([event]);
  render(<AdminAudit />);
  await screen.findByText('Решение по объявлению');
  const identifier = screen.getByText(entityId);
  expect(identifier.closest('details')?.open).toBe(false);
  fireEvent.change(screen.getByLabelText('Идентификатор объекта'), {
    target: { value: entityId },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти действия' }));
  await screen.findByText('Для этого объекта записей нет.');
  expect(api).toHaveBeenLastCalledWith('v1/admin/audit?entityId=' + entityId);
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтр' }));
  await screen.findByText('Решение по объявлению');
  expect(api).toHaveBeenLastCalledWith('v1/admin/audit');
});
test('retains the first page on a transient failure and clears it when access expires', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(
      Array.from({ length: 100 }, (_, i) => ({ ...event, id: String(i + 1) })),
    )
    .mockRejectedValueOnce(new Error('network'))
    .mockRejectedValueOnce(new ApiError('expired', 401));
  render(<AdminAudit />);
  fireEvent.click(await screen.findByRole('button', { name: 'Показать ещё' }));
  const retry = await screen.findByRole('button', { name: 'Повторить' });
  expect(screen.getAllByRole('listitem')).toHaveLength(100);
  fireEvent.click(retry);
  await screen.findByText('Сессия истекла. Войдите снова.');
  expect(api).toHaveBeenLastCalledWith('v1/admin/audit?after=100');
  expect(screen.queryByRole('listitem')).toBeNull();
});
