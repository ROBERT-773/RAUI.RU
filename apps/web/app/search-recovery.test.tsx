// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import * as Rural from './(regional-catalog)/kupit-dom-dacha-zemelnye_uchastki/[[...segments]]/page';
import Search from './search/page';
import { searchCatalog } from '../lib/server';
import { readCountryside } from '../lib/countryside';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('../components/search', () => ({ default: () => <h1>Каталог</h1> }));
afterEach(() => vi.unstubAllGlobals());

const rural = { params: Promise.resolve({}) };
const filtered = {
  searchParams: Promise.resolve({
    definition: JSON.stringify({ ruralPath: '/' }),
  }),
};
const directory = { key: '/', title: 'Дома', breadcrumbs: [], children: [] };

test.each([503, 429])(
  'directory failure %i on both rural routes',
  async (status) => {
    const get = vi.fn(
      async () =>
        new Response(null, { status, headers: { 'Retry-After': '36' } }),
    );
    vi.stubGlobal('fetch', get);
    for (const page of [await Rural.default(rural), await Search(filtered)]) {
      const html = renderToStaticMarkup(page);
      expect(html).toContain(
        status === 429
          ? 'Повторите через 36 сек.'
          : 'Поиск временно недоступен',
      );
      expect(html).not.toContain('Первое объявление');
      expect(html).not.toContain('application/ld+json');
    }
    expect((await Rural.generateMetadata(rural)).robots).toEqual({
      index: false,
      follow: true,
    });
    expect(get).toHaveBeenCalledTimes(3);
  },
);

test.each([503, 429])(
  'listing failure %i after successful directory',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('countryside?')
          ? Response.json(directory)
          : new Response(null, { status, headers: { 'Retry-After': '18' } }),
      ),
    );
    const html = renderToStaticMarkup(await Rural.default(rural));
    expect(html).toContain(
      status === 429 ? 'Повторите через 18 сек.' : 'Поиск временно недоступен',
    );
    expect(html).not.toContain('application/ld+json');
    expect((await Rural.generateMetadata(rural)).robots).toEqual({
      index: false,
      follow: true,
    });
  },
);

test('missing and invalid rural paths remain 404', async () => {
  const get = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', get);
  for (const path of ['/absent', '/invalid/../']) {
    await expect(readCountryside(path)).rejects.toThrow(/404/);
  }
  expect(get).toHaveBeenCalledTimes(1);
});

test('an interrupted or malformed response is not an empty inventory', async () => {
  for (const handler of [
    async () => {
      throw new TypeError('interrupted');
    },
    async () => new Response('{'),
    async () => Response.json({ total: 0 }),
  ]) {
    vi.stubGlobal('fetch', handler);
    expect(await searchCatalog({ limit: 20 })).toBeNull();
    expect(await readCountryside('/')).toBeNull();
  }
});
