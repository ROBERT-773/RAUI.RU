// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { test, vi, expect } from 'vitest';
import CityPage, { generateMetadata } from '../app/goroda/[...segments]/page';
import RegionalCatalogPage, { catalogMetadata } from './region-catalog-page';
import {
  regionalPages,
  regionalSearch,
  showFirst,
} from '../lib/regional-pages';
import { regionCatalogSitemap } from '../lib/sitemap';
import { BackendRateLimitError } from '../lib/backend';

const { searchCatalog } = vi.hoisted(() => ({ searchCatalog: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'local' }),
}));
vi.mock('../lib/server', () => ({ site: 'https://raui.ru', searchCatalog }));
vi.mock('./search', () => ({
  default: ({
    title,
    initialPage,
  }: {
    title: string;
    initialPage: { items: unknown[] };
  }) => (
    <>
      <h1>{title}</h1>
      <output>{initialPage.items.length}</output>
    </>
  ),
}));
const props = (...segments: string[]) => ({
  params: Promise.resolve({ segments }),
});
const pages = regionalPages.filter((p) => p.path.startsWith('/goroda/'));
const row = (n: number) => ({
  items: Array.from({ length: n }, () => ({
    id: 'sample',
    title: 'Квартира',
    price: 40000,
    price_per_m2: null,
    address: 'Долгопрудный',
    district: '',
    latitude: null,
    longitude: null,
    attributes: {},
    media: [],
    deal_type: 'long_rent',
    category: 'apartment',
    locality: 'Долгопрудный',
    region_code: 'moscow_oblast',
  })),
  cursor: null,
  total: n,
  totalIsEstimate: true,
  facets: {},
});
const marker = 'aria-label="Первое объявление"';
test('only curated pages are added to XML even without inventory, once each', () => {
  expect(regionalPages).toHaveLength(26);
  expect(pages).toHaveLength(18);
  const paths = regionalPages.map((p) => p.path);
  expect(new Set(paths).size).toBe(26);
  const xml = regionCatalogSitemap(
    { items: [], totals: { sale: 0, longRent: 0 } },
    'https://raui.ru',
    true,
    true,
    paths,
  );
  expect(xml.match(/<loc>/g)).toHaveLength(26);
  for (const page of regionalPages) {
    expect(xml).toContain('<loc>https://raui.ru' + page.path + '</loc>');
    expect(page.tables.length).toBeGreaterThan(0);
    expect(
      page.sections.every(
        (s) => s.lines.length && s.sources.length && s.checks.length,
      ),
    ).toBe(true);
  }
});
test.each(pages)(
  'city SSR, correct scope and invitation in $path',
  async (page) => {
    const args = props(...page.path.split('/').slice(2));
    for (const n of [0, 1, 0, 2, 3, 4, 0]) {
      searchCatalog.mockResolvedValue(row(n));
      const html = renderToStaticMarkup(await CityPage(args));
      expect(searchCatalog).toHaveBeenLastCalledWith(
        regionalSearch(page),
        true,
      );
      expect(html.includes(marker)).toBe(n === 0);
      expect(html.includes('/account?action=publish')).toBe(n === 0);
      if (n > 0) expect(html).toContain('<output>' + n + '</output>');
      else
        expect(html.indexOf(marker)).toBeGreaterThan(html.indexOf('</table>'));
      expect(html).toContain(page.headline);
      expect((await generateMetadata(args)).alternates.canonical).toBe(
        'https://raui.ru' + page.path,
      );
    }
  },
);
test('existing purchase and rental routes have the same visibility conditions', async () => {
  for (const slug of ['dolgoprudny', 'moskovskaya-oblast'])
    for (const intent of ['sale', 'long_rent'] as const)
      for (const n of [0, 1, 0, 2, 3, 0]) {
        searchCatalog.mockResolvedValue(row(n));
        const html = renderToStaticMarkup(
          await RegionalCatalogPage({ slug, intent }),
        );
        expect(html.includes(marker)).toBe(n === 0);
      }
});
test('unknown, partial and unavailable results never invite', async () => {
  expect(showFirst(null)).toBe(false);
  for (const userPage of [
    { ...row(0), total: 1 },
    { ...row(0), cursor: 'next' },
    { ...row(1), total: 0 },
  ])
    expect(showFirst(userPage)).toBe(false);
  const route = props('kazan', 'snyat-ofis');
  searchCatalog.mockResolvedValue(null);
  const city = renderToStaticMarkup(await CityPage(route));
  expect(city).toContain('Поиск временно недоступен');
  expect(city).toContain('>Повторить</button>');
  expect(city).not.toContain(marker);
  expect(city).not.toContain('application/ld+json');
  expect((await generateMetadata(route)).robots.index).toBe(false);
  for (const slug of [null, 'dolgoprudny', 'moskovskaya-oblast']) {
    const intent = 'long_rent';
    const html = renderToStaticMarkup(
      await RegionalCatalogPage({ slug, intent }),
    );
    expect(html).toContain('Поиск временно недоступен');
    expect(html).not.toContain(marker);
    expect(html).not.toContain('<output>');
    expect((await catalogMetadata(slug, intent)).robots).toEqual({
      index: false,
      follow: true,
    });
  }
  searchCatalog.mockRejectedValue(
    new BackendRateLimitError(new Response(null, { status: 429 })),
  );
  expect(renderToStaticMarkup(await CityPage(route))).not.toContain(marker);
  expect((await generateMetadata(route)).robots.index).toBe(false);
  for (const parts of [
    ['kazan', 'kupit-dom'],
    ['moskva'],
    ['kazan/snyat-ofis'],
    ['Kazan'],
  ])
    await expect(CityPage(props(...parts))).rejects.toThrow();
});
