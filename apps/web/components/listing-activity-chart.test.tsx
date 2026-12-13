import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import ListingActivityChart, {
  InteractiveListingActivity,
} from './listing-activity-chart';

afterEach(cleanup);

const points = [
  { day: '2026-12-31', views: 24, contactReveals: 0 },
  { day: '2027-01-02', views: 0, contactReveals: 12 },
  { day: '2027-01-03', views: 12, contactReveals: 6 },
] as const;

test('only requests the interactive chart in a supported drawer and keeps the CSS plot after a failed chunk', async () => {
  const load = vi.fn(() => {
    throw new Error('Chart chunk unavailable');
  });
  vi.doMock('./listing-activity-plot', load);
  const chart = (interactive: boolean, metric: 'both' | 'views') => (
    <InteractiveListingActivity value={interactive}>
      <ListingActivityChart
        points={points}
        metric={metric}
        onMetricChange={vi.fn()}
      />
    </InteractiveListingActivity>
  );
  try {
    vi.stubGlobal('ResizeObserver', undefined);
    const { container, rerender } = render(chart(true, 'both'));
    const bars = () =>
      container.querySelectorAll('[data-activity-plot="css"] [data-day] > div');
    expect(bars()).toHaveLength(6);
    expect(load).not.toHaveBeenCalled();
    vi.stubGlobal('ResizeObserver', class {});
    rerender(chart(false, 'both'));
    expect(load).not.toHaveBeenCalled();
    rerender(chart(true, 'both'));
    expect(bars()).toHaveLength(6);
    await act(() => vi.dynamicImportSettled());
    expect(load).toHaveBeenCalledTimes(1);
    expect(bars()).toHaveLength(6);
    rerender(chart(true, 'views'));
    expect(bars()).toHaveLength(3);
    expect(container.querySelectorAll('[data-activity-plot]')).toHaveLength(1);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(points.length);
  } finally {
    vi.doUnmock('./listing-activity-plot');
    vi.unstubAllGlobals();
  }
});

test('switches the displayed metric with the keyboard and scales its actual daily values', async () => {
  const user = userEvent.setup();
  const onMetricChange = vi.fn();
  const { container, rerender } = render(
    <ListingActivityChart
      points={points}
      metric="views"
      onMetricChange={onMetricChange}
    />,
  );
  const both = screen.getByRole('button', {
    name: 'Оба показателя',
    pressed: false,
  });
  const views = screen.getByRole('button', {
    name: 'Просмотры',
    pressed: true,
  });
  const contacts = screen.getByRole('button', {
    name: 'Открытия телефона',
    pressed: false,
  });
  const heights = () =>
    [...container.querySelectorAll<HTMLElement>('figure [title] > div')].map(
      (bar) => bar.style.getPropertyValue('--bar-height'),
    );
  expect(heights()).toEqual(['100%', '0%', '50%']);

  await user.tab();
  expect(document.activeElement).toBe(both);
  await user.keyboard('{Enter}');
  expect(onMetricChange).toHaveBeenLastCalledWith('both');
  await user.tab();
  expect(document.activeElement).toBe(views);
  await user.tab();
  expect(document.activeElement).toBe(contacts);
  await user.keyboard('{Enter}');
  expect(onMetricChange.mock.calls).toEqual([['both'], ['contactReveals']]);

  rerender(
    <ListingActivityChart
      points={points}
      metric="contactReveals"
      onMetricChange={onMetricChange}
    />,
  );
  expect(contacts.getAttribute('aria-pressed')).toBe('true');
  expect(document.activeElement).toBe(contacts);
  expect(heights()).toEqual(['0%', '100%', '50%']);
});

test('pairs the two readings for every date and uses one scale for both', () => {
  const { container, rerender } = render(
    <ListingActivityChart
      points={points}
      metric="both"
      onMetricChange={vi.fn()}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Оба показателя', pressed: true }),
  ).toBeTruthy();
  const columns = () => [...container.querySelectorAll('figure [data-day]')];
  const values = () =>
    columns().map((column) =>
      [...column.querySelectorAll<HTMLElement>('[data-metric]')].map((bar) => [
        bar.dataset.metric,
        bar.style.getPropertyValue('--bar-height'),
      ]),
    );
  expect(columns().map((column) => column.getAttribute('data-day'))).toEqual(
    points.map(({ day }) => day),
  );
  expect(values()).toEqual([
    [
      ['views', '100%'],
      ['contactReveals', '0%'],
    ],
    [
      ['views', '0%'],
      ['contactReveals', '50%'],
    ],
    [
      ['views', '50%'],
      ['contactReveals', '25%'],
    ],
  ]);
  expect(columns()[1]?.getAttribute('title')).toContain(
    'Просмотры: 0 · Открытия телефона: 12',
  );

  rerender(
    <ListingActivityChart
      points={[{ day: '2027-01-03', views: 10_000, contactReveals: 1 }]}
      metric="both"
      onMetricChange={vi.fn()}
    />,
  );
  expect(values()).toEqual([
    [
      ['views', '100%'],
      ['contactReveals', '0.01%'],
    ],
  ]);
});

test('shows exact counts for only the supplied UTC dates', async () => {
  const user = userEvent.setup();
  render(
    <ListingActivityChart
      points={points}
      metric="views"
      onMetricChange={vi.fn()}
    />,
  );
  const disclosure = screen.getByText('Показатели по дням');
  const details = disclosure.closest('details');
  expect(details?.open).toBe(false);
  await user.click(disclosure);
  expect(details?.open).toBe(true);
  const table = within(
    screen.getByRole('table', {
      name: 'Просмотры и открытия телефона по дням',
    }),
  );
  const [, december, january, third] = table.getAllByRole('row');
  expect(december!.querySelector('time')?.dateTime).toBe('2026-12-31');
  expect(within(december!).getByRole('rowheader').textContent).toMatch(
    /31 дек\..*2026/,
  );
  expect(
    within(december!)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['24', '0']);
  expect(january!.querySelector('time')?.dateTime).toBe('2027-01-02');
  expect(
    within(january!)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['0', '12']);
  expect(third!.querySelector('time')?.dateTime).toBe('2027-01-03');
  expect(table.getAllByRole('row')).toHaveLength(4);
});

test('keeps real zero values available and distinguishes missing history', async () => {
  const user = userEvent.setup();
  const zeroes = points.map((point) => ({
    ...point,
    views: 0,
    contactReveals: 0,
  }));
  const onMetricChange = vi.fn();
  const { container, rerender } = render(
    <ListingActivityChart
      points={zeroes}
      metric="views"
      onMetricChange={onMetricChange}
    />,
  );
  expect(screen.getByRole('status').textContent).toBe(
    'За этот период просмотров не было.',
  );
  expect(container.querySelector('figure')).toBeNull();
  await user.click(screen.getByText('Показатели по дням'));
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(
    Array(6).fill('0'),
  );

  rerender(
    <ListingActivityChart
      points={zeroes}
      metric="both"
      onMetricChange={onMetricChange}
    />,
  );
  expect(screen.getByRole('status').textContent).toBe(
    'За этот период просмотров и открытий телефона не было.',
  );
  expect(container.querySelector('figure')).toBeNull();

  rerender(
    <ListingActivityChart
      points={[]}
      metric="views"
      onMetricChange={onMetricChange}
    />,
  );
  expect(screen.getByRole('status').textContent).toBe(
    'За этот период нет данных по дням.',
  );
  expect(screen.queryByRole('table')).toBeNull();
});
