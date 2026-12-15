import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import AgentPersonalStats from './agent-personal-stats';

vi.mock('../lib/client', () => ({ api: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const totals = {
  windowDays: 14,
  listings: 1,
  views: 7,
  reveals: 2,
  statuses: {
    draft: 0,
    processing: 0,
    moderation: 0,
    published: 1,
    paused: 0,
    archived: 0,
    sold: 0,
    rented: 0,
    rejected: 0,
  },
};

const daily = Array.from({ length: 14 }, (_, index) => ({
  date: `2026-12-${String(index + 1).padStart(2, '0')}`,
  views: index === 1 ? 7 : 0,
  reveals: index === 1 ? 2 : 0,
  leads: index === 1 ? 1 : 0,
  publishedListings: index === 0 ? null : index === 1 ? 3 : 0,
}));

test('shows actual daily activity and keeps zero days visible', async () => {
  vi.mocked(api).mockResolvedValue({ ...totals, leads: 1, daily });
  render(<AgentPersonalStats detailed />);

  await screen.findByRole('heading', { name: 'Активность по дням' });
  expect(
    screen.getByRole('heading', { name: 'Активные объявления по дням' }),
  ).toBeTruthy();
  const table = screen.getByRole('table', { hidden: true });
  const rows = within(table).getAllByRole('row', { hidden: true });
  expect(rows).toHaveLength(15);
  expect(
    rows.slice(1, 3).map((row) =>
      within(row)
        .getAllByRole('cell', { hidden: true })
        .map((cell) => cell.textContent),
    ),
  ).toEqual([
    ['0', '0', '0', 'Нет данных'],
    ['7', '2', '1', '3'],
  ]);
});

test('keeps older API responses usable without daily data', async () => {
  vi.mocked(api).mockResolvedValue(totals);
  render(<AgentPersonalStats detailed />);

  await screen.findByText('Запросы телефона');
  expect(screen.queryByText('Активность по дням')).toBeNull();
});

test('keeps the catalog of objects visible when activity is empty', async () => {
  vi.mocked(api).mockResolvedValue({
    ...totals,
    views: 0,
    reveals: 0,
    daily: daily.map(({ date }) => ({ date, views: 0, reveals: 0, leads: 0 })),
  });
  render(<AgentPersonalStats detailed />);

  await screen.findByText('За этот период активности пока нет.');
  expect(screen.getByText('Объекты по статусам')).toBeTruthy();
  expect(screen.queryByRole('table', { hidden: true })).toBeNull();
});
