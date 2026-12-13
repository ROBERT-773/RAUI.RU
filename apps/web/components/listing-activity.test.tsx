import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import ListingActivity from './listing-activity';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const request = vi.mocked(api);
const report = {
  schemaVersion: 1,
  windowDays: 14,
  period: { startDate: '2026-11-28', endDate: '2026-12-11' },
  daily: [
    { day: '2026-11-30T00:00:00.000Z', views: 2, contact_reveals: 1 },
    { day: '2026-12-10', views: 5, contact_reveals: 3 },
  ],
  totals: {
    views: 7,
    contactReveals: 4,
    favorites: 6,
    leads: 10,
    messages: 22,
  },
};

afterEach(() => {
  cleanup();
  request.mockReset();
});

test('loads only on opening and separates the two ranges from current and lifetime counters', async () => {
  request.mockResolvedValue(report);
  render(<ListingActivity listingId="first" />);
  expect(request).not.toHaveBeenCalled();
  const toggle = screen.getByRole('button', { name: 'Статистика объявления' });
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await screen.findByText('В избранном сейчас');
  const totals = within(screen.getByLabelText('Итого за выбранный период'));
  expect(
    screen.getByRole('button', { name: 'Оба показателя', pressed: true }),
  ).toBeTruthy();
  expect(totals.getByText('7')).toBeTruthy();
  expect(totals.getByText('4')).toBeTruthy();
  expect(totals.getByText(/57,1\s% от числа просмотров/)).toBeTruthy();
  const breakdown = screen.getByText('Показатели по дням').closest('details');
  if (!breakdown) throw new Error('Missing daily breakdown');
  breakdown.open = true;
  const table = screen.getByRole('table', {
    name: 'Просмотры и открытия телефона по дням',
  });
  expect(within(table).getAllByRole('row')).toHaveLength(15);
  const firstDay = table
    .querySelector('time[datetime="2026-11-28"]')
    ?.closest('tr');
  if (!firstDay) throw new Error('Missing first day of the report period');
  expect(
    within(firstDay)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['0', '0']);
  fireEvent.click(screen.getByRole('button', { name: '7 дней' }));
  expect(totals.getByText('5')).toBeTruthy();
  expect(totals.getByText('3')).toBeTruthy();
  expect(totals.getByText(/60\s% от числа просмотров/)).toBeTruthy();
  expect(within(table).getAllByRole('row')).toHaveLength(8);
  expect(table.querySelector('time[datetime="2026-12-05"]')).toBeTruthy();
  const other = within(screen.getByLabelText('Избранное и обращения'));
  expect(other.getByText('6')).toBeTruthy();
  expect(other.getByText('10')).toBeTruthy();
  expect(other.getByText('22')).toBeTruthy();
  expect(request).toHaveBeenCalledExactlyOnceWith(
    'v1/analytics/listings/first',
  );
});

test('keeps the existing aggregate report when calendar bounds have not been returned', async () => {
  request.mockResolvedValue({ ...report, period: undefined });
  render(<ListingActivity listingId="legacy" initiallyOpen />);
  expect(await screen.findByText('За последние 14 дней')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '7 дней' })).toBeNull();
  expect(
    within(screen.getByLabelText('Итого за выбранный период')).getByText('7'),
  ).toBeTruthy();
});

test('retries a transient error and leaves a forbidden report unavailable', async () => {
  request
    .mockRejectedValueOnce(new ApiError('temporary', 503))
    .mockRejectedValueOnce(new ApiError('forbidden', 403));
  render(<ListingActivity listingId="one" initiallyOpen />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  expect(
    await screen.findByText(
      'Статистика доступна автору объявления с действующим доступом.',
    ),
  ).toBeTruthy();
  expect(screen.queryByLabelText('Итого за выбранный период')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

test('does not put a previous listing report under the next listing', async () => {
  let resolveFirst: (value: typeof report) => void = () => undefined;
  request
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    )
    .mockResolvedValueOnce({
      ...report,
      daily: [],
      totals: {
        views: 0,
        contactReveals: 0,
        favorites: 0,
        leads: 0,
        messages: 0,
      },
    });
  const view = render(<ListingActivity listingId="first" initiallyOpen />);
  view.rerender(<ListingActivity listingId="second" initiallyOpen />);
  await screen.findByText('В избранном сейчас');
  await act(async () => resolveFirst(report));
  const totals = within(screen.getByLabelText('Итого за выбранный период'));
  expect(totals.getAllByText('0')).toHaveLength(2);
  expect(totals.queryByText('7')).toBeNull();
  expect(totals.queryByText(/от числа просмотров/)).toBeNull();
});
