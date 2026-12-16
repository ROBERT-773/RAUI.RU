import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import AccountWallet from './account-wallet';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
vi.mock('./listing-promotion', () => ({ AccountPromotionBalance: () => null }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const path = 'v1/account/wallet';
const empty = {
  currency: 'RUB',
  balanceMinor: '0',
  items: [],
  nextCursor: null,
  packages: [],
};
const operation = {
  id: 'placement',
  kind: 'placement',
  state: 'posted',
  amountMinor: '-123450',
  createdAt: '2026-12-15T11:00:00Z',
};
const current = {
  ...empty,
  balanceMinor: '345600',
  items: [operation],
  nextCursor: 'page+2',
};
const more = () =>
  screen.findByRole('button', { name: 'Показать ещё операции' });

test('an empty wallet explains unavailable top-ups without a payment control', async () => {
  vi.mocked(api).mockResolvedValueOnce(empty);
  render(<AccountWallet />);

  const balance = within(await screen.findByRole('region', { name: 'Баланс' }));
  expect(balance.getByText('0 ₽')).toBeTruthy();
  expect(balance.getByText('Пополнение пока недоступно.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Пополнить/ })).toBeNull();
  expect(screen.queryByRole('link', { name: /Пополнить/ })).toBeNull();
  expect(screen.queryByText('Пополнить')).toBeNull();
  expect(screen.getByText('Операций пока нет.')).toBeTruthy();
  expect(screen.getByText('Купленных пакетов пока нет.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /ещё операции/ })).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([[path]]);
});

test('the next page updates existing operations and adds earlier ones once', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(current)
    .mockResolvedValueOnce({
      ...empty,
      items: [
        { ...operation, state: 'cancelled' },
        {
          ...operation,
          id: 'refund',
          kind: 'refund',
          amountMinor: '20000',
          createdAt: '2026-12-14T11:00:00Z',
        },
      ],
    });
  render(<AccountWallet />);

  const history = within(
    await screen.findByRole('region', { name: 'История операций' }),
  );
  expect(history.getByText('Проведена')).toBeTruthy();
  expect(history.getByText('−1 234,50 ₽')).toBeTruthy();
  fireEvent.click(await more());

  await history.findByText('Возврат');
  expect(api).toHaveBeenLastCalledWith(path + '?before=page%2B2');
  expect(history.getAllByRole('listitem')).toHaveLength(2);
  expect(history.getByText('Размещение')).toBeTruthy();
  expect(history.getByText('Отменена')).toBeTruthy();
  expect(history.getByText('200 ₽')).toBeTruthy();
  expect(history.queryByRole('button')).toBeNull();
});

test('retry after an initial 503 requests the wallet again', async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError('Unavailable', 503))
    .mockResolvedValueOnce(current);
  render(<AccountWallet />);

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Не удалось загрузить кошелёк.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByText('3 456 ₽');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([[path], [path]]);
});

test('a later 503 keeps the current history and retries the same cursor', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(current)
    .mockRejectedValueOnce(new ApiError('Unavailable', 503))
    .mockResolvedValueOnce({ ...current, items: [], nextCursor: null });
  render(<AccountWallet />);
  fireEvent.click(await more());

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Не удалось загрузить следующие операции.',
  );
  expect(screen.getByText('Размещение')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  const history = within(
    screen.getByRole('region', { name: 'История операций' }),
  );
  await waitFor(() => expect(history.queryByRole('button')).toBeNull());
  expect(screen.getByText('Размещение')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(vi.mocked(api).mock.calls).toEqual([
    [path],
    [path + '?before=page%2B2'],
    [path + '?before=page%2B2'],
  ]);
});

test('a paginated 403 clears all wallet data and starts retry from page one', async () => {
  const pack = {
    id: 'package',
    title: 'Проверочный пакет',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2027-01-01T00:00:00Z',
    priceMinor: '150000',
    region: null,
    propertyType: null,
    placementsTotal: 2,
    placementsUsed: 1,
    promotionsTotal: 0,
    promotionsUsed: 0,
  };
  vi.mocked(api)
    .mockResolvedValueOnce({ ...current, packages: [pack] })
    .mockRejectedValueOnce(new ApiError('Forbidden', 403))
    .mockResolvedValueOnce(empty);
  render(<AccountWallet />);

  await screen.findByText(pack.title);
  expect(screen.getByText('3 456 ₽')).toBeTruthy();
  expect(screen.getByText('Размещение')).toBeTruthy();
  fireEvent.click(await more());
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Нет доступа к кошельку. Проверьте вход в аккаунт.',
  );
  expect(screen.queryByText('3 456 ₽')).toBeNull();
  expect(screen.queryByText('Размещение')).toBeNull();
  expect(screen.queryByText(pack.title)).toBeNull();
  expect(screen.queryByRole('button', { name: /ещё операции/ })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByText('Операций пока нет.');
  expect(api).toHaveBeenLastCalledWith(path);
  expect(screen.queryByText('Размещение')).toBeNull();
});
