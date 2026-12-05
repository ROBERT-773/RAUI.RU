import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import SavedSearchSubscription from './saved-search-subscription';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const endpoint = 'v1/account/saved-searches/search-id/subscription';

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(cleanup);

function open() {
  render(<SavedSearchSubscription id="search-id" />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Письма о новых объявлениях' }),
  );
}

test('enables and disables emails for one saved search with current versions', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({ enabled: false, version: 3, emailAvailable: true })
    .mockResolvedValueOnce({ enabled: true, version: 4, emailAvailable: true })
    .mockResolvedValueOnce({
      enabled: false,
      version: 5,
      emailAvailable: true,
    });
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Включить письма' }),
  );
  await screen.findByText('Письма по этому поиску включены.');
  expect(api).toHaveBeenNthCalledWith(2, endpoint, 'POST', {
    enabled: true,
    version: 3,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отключить письма' }));
  await screen.findByText('Письма по этому поиску выключены.');
  expect(api).toHaveBeenNthCalledWith(3, endpoint, 'POST', {
    enabled: false,
    version: 4,
  });
});

test('offers account settings when email is unavailable and leaves delivery off', async () => {
  vi.mocked(api).mockResolvedValue({
    enabled: false,
    version: 3,
    emailAvailable: false,
  });
  open();
  expect(
    await screen.findByRole('link', { name: 'Настройки аккаунта' }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Включить письма' })).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

test('a stale version requires another explicit confirmation', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({ enabled: false, version: 3, emailAvailable: true })
    .mockRejectedValueOnce(new ApiError('Изменились настройки', 409))
    .mockResolvedValueOnce({
      enabled: false,
      version: 4,
      emailAvailable: true,
    });
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Включить письма' }),
  );
  await screen.findByText(/Настройки изменились/);
  fireEvent.click(screen.getByRole('button', { name: 'Обновить настройки' }));
  await waitFor(() => {
    expect(api).toHaveBeenCalledTimes(3);
    expect(
      screen.getByRole('button', { name: 'Включить письма' }),
    ).toBeTruthy();
  });
  expect(api).toHaveBeenNthCalledWith(3, endpoint);
});
