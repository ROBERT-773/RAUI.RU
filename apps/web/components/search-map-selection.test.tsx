import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { SearchPage } from '@raui/types/product';
import { afterEach, expect, test, vi } from 'vitest';
import SearchProduct from './search';

const api = vi.hoisted(() => vi.fn());
vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api,
  track: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ onSelect }: { onSelect: (ids: string[]) => void }) => (
      <div>
        <button onClick={() => onSelect(['A'])}>Метка A</button>
        <button onClick={() => onSelect(['B'])}>Метка B</button>
      </div>
    ),
}));

function result(id: string): SearchPage {
  return {
    items: [
      {
        id,
        title: 'Объект ' + id,
        address: '',
        locality: '',
        district: '',
        deal_type: 'sale',
        category: 'apartment',
        price: 1000,
        price_per_m2: null,
        longitude: 0,
        latitude: 0,
        attributes: {},
        media: [],
      },
    ],
    cursor: null,
    total: 1,
    totalIsEstimate: false,
    facets: {},
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function mapHarness() {
  const calls: ReturnType<typeof deferred<SearchPage>>[] = [];
  api.mockImplementation(async (url: string) => {
    if (url === 'v1/search/selection') {
      const call = deferred<SearchPage>();
      calls.push(call);
      return call.promise;
    }
    if (url === 'v1/search') return result('Все');
    return url.includes('/categories/') ? [] : { items: [] };
  });
  const view = render(
    <SearchProduct initialMode="map" initialPage={result('Все')} />,
  );
  return { calls, view };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  api.mockReset();
});

test.each(['success', 'failure'])(
  'the last map selection wins a late %s',
  async (outcome) => {
    const { calls } = mapHarness();
    fireEvent.click(screen.getByRole('button', { name: 'Метка A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Метка B' }));
    await act(async () => calls[1]!.resolve(result('B')));
    expect(await screen.findByRole('link', { name: /Объект B/ })).toBeTruthy();
    await act(async () => {
      if (outcome === 'success') calls[0]!.resolve(result('A'));
      else calls[0]!.reject(new Error('Устаревшая ошибка'));
    });
    expect(screen.getByRole('link', { name: /Объект B/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  },
);

test('clearing a pending selection restores the list and ignores its late result', async () => {
  const { calls } = mapHarness();
  fireEvent.click(screen.getByRole('button', { name: 'Метка A' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать все в области' }),
  );
  await screen.findByRole('link', { name: /Объект Все/ });
  await act(async () => calls[0]!.resolve(result('A')));
  expect(screen.getByRole('link', { name: /Объект Все/ })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Объект A/ })).toBeNull();
});

test('a failed selection can be retried, and navigation ignores its pending retry', async () => {
  const { calls, view } = mapHarness();
  fireEvent.click(screen.getByRole('button', { name: 'Метка A' }));
  await act(async () => calls[0]!.reject(new Error('Ошибка метки')));
  expect(screen.getByRole('alert').textContent).toContain(
    'Не удалось загрузить объявления. Попробуйте ещё раз.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(calls).toHaveLength(2);
  view.rerender(
    <SearchProduct
      initialMode="list"
      initialDefinition={{ q: 'новый' }}
      initialPage={result('Новый')}
    />,
  );
  await act(async () => calls[1]!.resolve(result('A')));
  expect(screen.getByRole('link', { name: /Объект Новый/ })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('prices and map share the region directory, and expired public counts refresh', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(100000);
  let counts = 0;
  api.mockImplementation(async (url: string) => {
    if (url === 'v1/regions')
      return { items: [{ code: 'moscow', name: 'Москва' }] };
    if (url === 'v1/search/region-counts')
      return { items: [{ code: 'moscow', count: ++counts }] };
    return url.includes('/categories/') ? [] : result('Все');
  });
  const view = render(
    <SearchProduct initialDefinition={{ price: { min: 1 } }} />,
  );
  await screen.findByRole('option', { name: 'Москва (1)' });
  view.rerender(<SearchProduct initialDefinition={{ price: { min: 2 } }} />);
  await screen.findByRole('option', { name: 'Москва (1)' });
  view.rerender(
    <SearchProduct
      initialDefinition={{ price: { min: 2 } }}
      initialMode="map"
    />,
  );
  await screen.findByRole('option', { name: 'Москва (1)' });
  expect(api.mock.calls.filter(([url]) => url === 'v1/regions')).toHaveLength(
    1,
  );
  expect(counts).toBe(1);
  now.mockReturnValue(165000);
  view.rerender(<SearchProduct initialDefinition={{ price: { min: 3 } }} />);
  await screen.findByRole('option', { name: 'Москва (2)' });
  expect(api.mock.calls.filter(([url]) => url === 'v1/regions')).toHaveLength(
    1,
  );
  expect(counts).toBe(2);
});

test('reuses in-flight region data across navigation and retries a failed count', async () => {
  const regions = deferred<{ items: { code: string; name: string }[] }>();
  let counts = 0;
  api.mockImplementation(async (url: string) => {
    if (url === 'v1/regions') return regions.promise;
    if (url === 'v1/search/region-counts') {
      if (++counts === 1) throw new Error('Пересчёт временно недоступен');
      return { items: [{ code: 'omsk', count: 3 }] };
    }
    return url.includes('/categories/') ? [] : result('Все');
  });
  const view = render(<SearchProduct />);
  await waitFor(() => expect(counts).toBe(1));
  view.rerender(<SearchProduct initialMode="map" />);
  await act(async () =>
    regions.resolve({ items: [{ code: 'omsk', name: 'Омская область' }] }),
  );
  await screen.findByRole('option', { name: 'Омская область (3)' });
  expect(api.mock.calls.filter(([url]) => url === 'v1/regions')).toHaveLength(
    1,
  );
});

test('changing only the map area keeps its element mounted and replaces its results', async () => {
  api.mockImplementation(
    async (url: string, _method: string, body?: { bounds?: number[] }) => {
      if (url === 'v1/search') return result(body?.bounds ? 'Область' : 'Все');
      return url.includes('/categories/') ? [] : { items: [] };
    },
  );
  const view = render(
    <SearchProduct initialMode="map" initialDefinition={{ limit: 20 }} />,
  );
  await screen.findByRole('link', { name: /Объект Все/ });
  const marker = screen.getByRole('button', { name: 'Метка A' });
  view.rerender(
    <SearchProduct
      initialMode="map"
      initialDefinition={{ limit: 20, bounds: [37, 55, 38, 56] }}
    />,
  );
  await screen.findByRole('link', { name: /Объект Область/ });
  expect(screen.getByRole('button', { name: 'Метка A' })).toBe(marker);
});
