// @vitest-environment node
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import RegionalCatalogPage, { catalogMetadata } from './region-catalog-page';
import { BackendRateLimitError } from '../lib/backend';

const { searchCatalog } = vi.hoisted(() => ({ searchCatalog: vi.fn() }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'region-test' }),
}));
vi.mock('../lib/server', () => ({ site: 'https://raui.ru', searchCatalog }));
vi.mock('./search', () => ({
  default: function Search({
    title,
    children,
  }: {
    title: string;
    children: ReactNode;
  }) {
    return (
      <>
        <h1>{title}</h1>
        {children}
      </>
    );
  },
}));

test('shows a temporary retry state when the regional catalog is rate limited', async () => {
  searchCatalog.mockRejectedValue(
    new BackendRateLimitError(
      new Response(null, { status: 429, headers: { 'Retry-After': '37' } }),
    ),
  );
  const props = { slug: 'moskovskaya-oblast', intent: 'long_rent' } as const;
  const markup = renderToStaticMarkup(await RegionalCatalogPage(props));
  expect(markup).toContain('Сервис временно занят. Повторите через 37 сек.');
  expect(markup).toContain('Повторить загрузку');
  expect(markup).not.toContain('application/ld+json');
  expect((await catalogMetadata(props.slug, props.intent)).robots).toEqual({
    index: false,
    follow: true,
  });
});

test.each([
  ['moskva', 'all', '/region/moskva'],
  [null, 'sale', '/kupit'],
  [null, 'long_rent', '/snyat'],
  ['dolgoprudny', 'sale', '/kupit-kvartiru/dolgoprudny'],
] as const)(
  'keeps the catalog canonical URL, Open Graph and structured data aligned for %s %s',
  async (slug, intent, path) => {
    searchCatalog.mockResolvedValue({ items: [{}] });
    const meta = await catalogMetadata(slug, intent);
    const url = 'https://raui.ru' + path;
    expect(meta.alternates?.canonical).toBe(url);
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      title: meta.title,
      description: meta.description,
      url,
      locale: 'ru_RU',
      siteName: 'РАУИ',
      images: [{ url: 'https://raui.ru/raui-logo-sapphire.png', alt: 'РАУИ' }],
    });
    const markup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug, intent }),
    );
    const ld = markup.match(
      /<script type="application\/ld\+json" nonce="region-test">([^<]+)<\/script>/,
    );
    if (!ld?.[1]) throw new Error('В каталоге отсутствует разметка JSON-LD');
    expect(JSON.parse(ld[1])).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': url,
      name: meta.title,
      description: meta.description,
      url,
      isPartOf: { '@id': 'https://raui.ru/#website' },
    });
  },
);

test.each([
  [null, 'sale', '/kupit', '/snyat'],
  [null, 'long_rent', '/snyat', '/kupit'],
  ['moskva', 'all', '/region/moskva', '/moskva/kupit-kvartiru'],
] as const)(
  'переходы по каталогу %s %s не дублируют карту и текущую страницу',
  async (slug, intent, current, other) => {
    searchCatalog.mockResolvedValue({ items: [] });
    const markup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug, intent }),
    );
    const nav = markup.match(
      /<nav[^>]*aria-label="Разделы каталога"[^>]*>(.*?)<\/nav>/s,
    )?.[1];
    expect(nav).toContain('Другие разделы');
    expect(nav).toContain('href="' + other + '"');
    expect(nav).not.toContain('href="' + current + '"');
    expect(nav).not.toContain('mode=map');
    expect(nav).not.toContain('На карте');
    expect(markup.indexOf('<h1>')).toBeLessThan(
      markup.indexOf('Другие разделы'),
    );
  },
);

describe('Dolgoprudny apartments for sale', () => {
  beforeEach(() => {
    searchCatalog.mockReset();
  });

  test('uses the apartment sale group within the city and conditionally allows indexing', async () => {
    searchCatalog.mockResolvedValueOnce({ items: [{}] });
    const meta = await catalogMetadata('dolgoprudny', 'sale');
    expect(searchCatalog).toHaveBeenLastCalledWith(
      {
        regionCode: 'moscow_oblast',
        locality: 'Долгопрудный',
        dealType: 'sale',
        categoryGroup: 'apartments_for_sale',
        limit: 20,
      },
      true,
    );
    expect(meta).toMatchObject({
      title: 'Купить квартиру в Долгопрудном',
      alternates: { canonical: 'https://raui.ru/kupit-kvartiru/dolgoprudny' },
      robots: { index: true, follow: true },
    });

    searchCatalog.mockResolvedValueOnce({ items: [] });
    const empty = await catalogMetadata('dolgoprudny', 'sale');
    expect(empty.robots).toEqual({ index: false, follow: true });
  });

  test('links the city and region purchase catalogs in both directions', async () => {
    searchCatalog.mockResolvedValue({ items: [] });
    const regionalMarkup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug: 'moskovskaya-oblast', intent: 'sale' }),
    );
    expect(regionalMarkup).toContain('href="/kupit-kvartiru/dolgoprudny"');
    const cityMarkup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug: 'dolgoprudny', intent: 'sale' }),
    );
    expect(cityMarkup).toContain('<h1>Купить квартиру в Долгопрудном</h1>');
    expect(cityMarkup).toContain('href="/kupit-kvartiru/moskovskaya-oblast"');
  });
});

test.each([
  ['moskva', 'sale', 'moscow', { categoryGroup: 'apartments_for_sale' }],
  ['tatarstan', 'sale', 'tatarstan', { categoryGroup: 'apartments_for_sale' }],
  ['moskva', 'long_rent', 'moscow', { category: 'apartment' }],
  ['tatarstan', 'long_rent', 'tatarstan', { category: 'apartment' }],
] as const)(
  'uses the matching apartment criteria in %s for %s',
  async (slug, intent, regionCode, category) => {
    searchCatalog.mockResolvedValue({ items: [] });
    await RegionalCatalogPage({ slug, intent });
    expect(searchCatalog).toHaveBeenLastCalledWith(
      {
        regionCode,
        dealType: intent,
        ...category,
        limit: 20,
      },
      true,
    );
  },
);
