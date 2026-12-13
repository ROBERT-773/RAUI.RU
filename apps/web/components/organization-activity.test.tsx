import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import OrganizationActivity from './organization-activity';

vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('periods spell out their duration and the report distinguishes missing observations from zero events', async () => {
  vi.mocked(api).mockResolvedValue({
    daily: [{ date: '2026-12-01', views: null, reveals: null, placements: 0 }],
    retentionDays: 180,
  });
  render(<OrganizationActivity organizationId="agency" />);
  const periods = within(
    screen.getByRole('navigation', { name: 'Период аналитики' }),
  );
  expect(periods.getByText('Неделя').getAttribute('aria-pressed')).toBe('true');
  expect(
    await screen.findByRole('button', { name: 'Размещения 0' }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Просмотры объявлений Нет данных' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('Как читать показатели'));
  expect(screen.getByText(/Звонки здесь не учитываются/)).toBeTruthy();
  fireEvent.click(periods.getByText('Полгода'));
  expect(api).toHaveBeenLastCalledWith(
    'v1/organizations/agency/activity?period=180&offset=0',
  );
  expect(
    await screen.findByRole('button', { name: 'Размещения 0' }),
  ).toBeTruthy();
});
