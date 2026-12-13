import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FeedRunReport from './feed-run-report';
import { api, ApiError } from '../lib/client';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const path = 'v1/account/feeds/first/runs/run-3';
const endpoint = path + '/comparison';
const summary = {
  id: 'run-3',
  status: 'succeeded',
  error: null,
  stats: {
    total: 4,
    valid: 4,
    created: 1,
    updated: 1,
    unchanged: 2,
    quarantined: 0,
  },
};
const available = {
  status: 'available',
  reason: null,
  previousRunId: 'run-2',
  counts: { missing: 1, added: 0, returned: 1, price_changed: 0 },
  items: [],
  nextCursor: null,
};
const absent = {
  kind: 'missing',
  externalReference: 'apt-31',
  title: null,
  listingId: 'private-record',
  previousPrice: 1100000,
  currentPrice: null,
};
const returned = {
  kind: 'returned',
  externalReference: 'apt-27',
  title: 'Квартира у парка',
  listingId: 'private-record-2',
  previousPrice: 8200000,
  currentPrice: 7970000.5,
};
const toggle = () =>
  screen.findByRole('button', { name: 'Сравнить с предыдущей загрузкой' });

test('opens on demand with a keyboard, preserves the first page across retry and displays both exact prices of a returning offer', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  vi.mocked(api).mockImplementation(async (url) => {
    if (url === path) return summary;
    const query = new URL('https://example.test/' + url).searchParams;
    if (!url.startsWith(endpoint + '?') || query.get('limit') !== '20')
      throw new Error('Unexpected request');
    if (!query.has('after'))
      return { ...available, items: [absent], nextCursor: 'a+/=&' };
    if (query.get('after') !== 'a+/=&' || ++attempts === 1)
      throw new Error('Temporary');
    return { ...available, items: [returned] };
  });
  render(<FeedRunReport path={path} kind="apply" />);
  const button = await toggle();
  expect(api).toHaveBeenCalledTimes(1);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  await user.tab();
  expect(document.activeElement).toBe(button);
  await user.keyboard('{Enter}');
  const region = within(
    await screen.findByRole('region', { name: 'Сравнение загрузок' }),
  );
  expect(await region.findByText('apt-31', { exact: false })).toBeTruthy();
  expect(region.queryByRole('link')).toBeNull();
  await user.click(region.getByRole('button', { name: 'Показать ещё' }));
  await region.findByRole('alert');
  expect(region.getByText('apt-31', { exact: false })).toBeTruthy();
  await user.click(region.getByRole('button', { name: 'Повторить' }));
  const row = (await region.findByText('Квартира у парка')).closest('li')!;
  expect(row.textContent?.replace(/\s/g, '')).toContain('8200000₽');
  expect(row.textContent?.replace(/\s/g, '')).toContain('7970000,5₽');
  expect(region.getAllByRole('listitem')).toHaveLength(2);
  expect(region.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Скрыть сравнение' }));
  expect(screen.queryByText('Квартира у парка')).toBeNull();
});

test('switching a filter discards old rows and ignores a late page from another filter', async () => {
  let finish: (value: unknown) => void = () => {};
  vi.mocked(api).mockImplementation(async (url) => {
    if (url === path) return summary;
    const q = new URL('https://example.test/' + url).searchParams;
    if (q.get('kind') === 'returned')
      return { ...available, items: [returned] };
    if (q.has('after'))
      return new Promise((resolve) => {
        finish = resolve;
      });
    return { ...available, items: [absent], nextCursor: 'b' };
  });
  render(<FeedRunReport path={path} kind="apply" />);
  fireEvent.click(await toggle());
  await screen.findByText(/apt-31/);
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  fireEvent.change(
    screen.getByRole('combobox', { name: 'Показать изменения' }),
    { target: { value: 'returned' } },
  );
  await screen.findByText('Квартира у парка');
  await act(async () =>
    finish({
      ...available,
      items: [{ ...absent, externalReference: 'stale' }],
    }),
  );
  expect(screen.queryByText(/apt-31|stale/)).toBeNull();
  expect(screen.getByText(/apt-27/)).toBeTruthy();
});

test.each([
  [
    'no_previous_run',
    /предыдущей.*загрузки|сравнения.*две|следующей успешной загрузки/i,
  ],
  ['incomplete_history', /истори|данных для сравнения/i],
  ['run_not_eligible', /сравнение недоступно|сравнить.*нельзя/i],
])(
  'shows why %s is unavailable without displaying it as an empty comparison',
  async (reason, message) => {
    vi.mocked(api).mockImplementation(async (url) =>
      url === path
        ? summary
        : {
            status: 'unavailable',
            reason,
            previousRunId: null,
            counts: null,
            items: [],
            nextCursor: null,
          },
    );
    render(<FeedRunReport path={path} kind="apply" />);
    fireEvent.click(await toggle());
    const region = within(
      await screen.findByRole('region', { name: 'Сравнение загрузок' }),
    );
    expect(await region.findByText(message)).toBeTruthy();
    expect(region.queryByRole('combobox')).toBeNull();
  },
);

test('an identical pair explains the empty result without offering irrelevant filters', async () => {
  vi.mocked(api).mockImplementation(async (url) =>
    url === path
      ? summary
      : {
          ...available,
          counts: { missing: 0, added: 0, returned: 0, price_changed: 0 },
        },
  );
  render(<FeedRunReport path={path} kind="apply" />);
  fireEvent.click(await toggle());
  expect(await screen.findByText(/различий.*нет/i)).toBeTruthy();
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('revoked access on the next page clears already loaded private rows', async () => {
  vi.mocked(api).mockImplementation(async (url) => {
    if (url === path) return summary;
    if (url.includes('after=')) throw new ApiError('Forbidden', 403);
    return { ...available, items: [absent], nextCursor: 'b' };
  });
  render(<FeedRunReport path={path} kind="apply" />);
  fireEvent.click(await toggle());
  await screen.findByText(/apt-31/);
  fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/доступ/i);
  expect(screen.queryByText(/apt-31/)).toBeNull();
});

test.each([
  ['preview', 'succeeded'],
  ['apply', 'quarantined'],
  ['apply', 'failed'],
] as const)(
  'offers comparison only for error-free applied XML, not %s/%s',
  async (kind, status) => {
    vi.mocked(api).mockResolvedValue({
      ...summary,
      status,
      error: status === 'failed' ? 'invalid_feed' : null,
    });
    render(<FeedRunReport path={path} kind={kind} />);
    await screen.findByText(
      /Получено|Проверено объектов|Не удалось прочитать XML/,
    );
    expect(
      screen.queryByRole('button', { name: 'Сравнить с предыдущей загрузкой' }),
    ).toBeNull();
  },
);
