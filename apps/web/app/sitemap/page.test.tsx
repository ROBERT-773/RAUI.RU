import { render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { site } from '../../lib/server';
import SitemapPage, { generateMetadata } from './page';

const { searchCatalog } = vi.hoisted(() => ({
  searchCatalog: vi.fn().mockResolvedValue(null),
}));
const { backendFetch } = vi.hoisted(() => ({
  backendFetch: vi.fn().mockImplementation(async () => Response.json([])),
}));
vi.mock('../../lib/backend', () => ({ backendFetch }));
vi.mock('../../lib/server', () => ({ site: 'https://raui.ru', searchCatalog }));

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'sitemap-test' }),
}));

test('карта сайта сохраняет разделы, уникальные ссылки и публичную разметку', async () => {
  const metadata = await generateMetadata({});
  const { getByRole, container } = render(await SitemapPage());
  const sections = within(getByRole('navigation', { name: 'Разделы РАУИ' }));
  expect(sections.getAllByRole('heading', { level: 2 })).toHaveLength(5);
  const links = sections
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));
  expect(links).toHaveLength(26);
  expect(links.filter((link) => link?.startsWith('/goroda/'))).toHaveLength(7);
  expect(new Set(links).size).toBe(links.length);
  expect(links).toEqual(
    expect.arrayContaining([
      '/search',
      '/support',
      '/professionals?kind=agent',
      '/professionals?kind=agency',
    ]),
  );
  expect(getByRole('link', { name: /XML-карта/ }).getAttribute('href')).toBe(
    '/sitemap.xml',
  );

  const url = site + '/sitemap';
  expect(metadata.alternates?.canonical).toBe(url);
  expect(metadata.openGraph).toMatchObject({
    title: metadata.title,
    description: metadata.description,
    url,
  });
  const ld = container.querySelector('script[type="application/ld+json"]');
  expect(ld?.getAttribute('nonce')).toBe('sitemap-test');
  expect(JSON.parse(ld?.textContent ?? '{}')).toMatchObject({
    '@type': 'CollectionPage',
    name: metadata.title,
    url,
  });
});

test('HTML-карта показывает аренду в Долгопрудном только при наличии квартир', async () => {
  const rental = {
    region_code: 'moscow_oblast',
    locality: 'Долгопрудный',
    deal_type: 'long_rent',
    category: 'apartment',
  };
  const path = 'href="/snyat-kvartiru/dolgoprudny"';
  searchCatalog.mockResolvedValueOnce({ items: [rental] });
  expect(renderToStaticMarkup(await SitemapPage())).toContain(path);
  for (const result of [
    null,
    { items: [] },
    { items: [{ ...rental, locality: 'Химки' }] },
  ]) {
    searchCatalog.mockResolvedValueOnce(result);
    const html = renderToStaticMarkup(await SitemapPage());
    expect(html).not.toContain(path);
    expect(html).toContain('href="/snyat"');
  }
});

const rows = Array.from({ length: 45 }, (_, index) => ({
  id:
    (index + 1).toString(16).padStart(8, '0') + '-1234-4567-8765-000000000001',
  published_at: '2026-12-20T12:00:00Z',
}));

test('SSR covers all 45 listings in fixed UUID order over three pages without JavaScript or expiring cursors', async () => {
  backendFetch.mockClear();
  const visited: string[] = [];
  for (const start of [0, 20, 40]) {
    const after = rows[start - 1]?.id;
    const params = { searchParams: Promise.resolve(after ? { after } : {}) };
    const expected = rows.slice(start, start + 20).map(({ id }) => id);
    backendFetch
      .mockResolvedValueOnce(Response.json(rows.slice(start, start + 21)))
      .mockResolvedValueOnce(
        Response.json({
          items: [...expected].reverse().map((id) => ({
            id,
            title: 'Квартира',
            locality: 'Москва',
            price: 35000,
            deal_type: 'long_rent',
          })),
        }),
      );
    const html = renderToStaticMarkup(await SitemapPage(params));
    const url =
      '/v1/search/sitemap?limit=21' + (after ? '&after=' + after : '');
    expect(backendFetch.mock.calls.at(-2)?.[0]).toBe(url);
    expect(backendFetch.mock.calls.at(-1)?.[0]).toBe('/v1/search/selection');
    expect(JSON.parse(backendFetch.mock.calls.at(-1)?.[2].body).ids).toEqual(
      expected,
    );
    const ids = Array.from(
      html.matchAll(/href="\/listings\/([^"]+)"/g),
      ([, id]) => id!,
    );
    expect(ids).toEqual(expected);
    visited.push(...ids);
    expect(html).toContain('Москва · Квартира');
    if (start < 40) {
      expect(html).toContain(
        'href="/sitemap?after=' + expected.at(-1) + '#listings" rel="next"',
      );
    } else expect(html).not.toContain('rel="next"');
    if (after) {
      expect(html).toContain('href="/sitemap#listings"');
      const meta = await generateMetadata(params);
      expect(meta.alternates?.canonical).toBe(site + '/sitemap?after=' + after);
      expect(meta.robots).toEqual({ index: false, follow: true });
    }
  }
  expect(visited).toEqual(rows.map(({ id }) => id));
});

test('a title lookup outage keeps public listing links and a sitemap outage keeps the section links', async () => {
  backendFetch
    .mockResolvedValueOnce(Response.json(rows.slice(0, 1)))
    .mockRejectedValueOnce(new Error('timeout'));
  const html = renderToStaticMarkup(await SitemapPage());
  expect(html).toContain('href="/listings/' + rows[0]!.id + '"');
  expect(html).toContain('Объявление 1 от');
  for (const response of [
    new Response(null, { status: 503 }),
    Response.json([rows[0], rows[0]]),
    Response.json([{ id: '../account', published_at: rows[0]!.published_at }]),
  ]) {
    backendFetch.mockResolvedValueOnce(response);
    const unavailable = renderToStaticMarkup(await SitemapPage());
    expect(unavailable).not.toContain('href="/listings/');
    expect(unavailable).toContain('Не удалось загрузить список');
    expect(unavailable).toContain('href="/kupit"');
  }
});

test('invalid pagination requests fail before any backend request', async () => {
  backendFetch.mockClear();
  searchCatalog.mockClear();
  for (const after of [
    'unsafe',
    '00000000-0000-0000-0000-000000000001',
    '11111111-2222-4333-7444-555555555555',
    '11111111-2222-9333-8444-555555555555',
    [rows[0]!.id, rows[1]!.id],
  ]) {
    const params = { searchParams: Promise.resolve({ after }) };
    await expect(SitemapPage(params)).rejects.toThrow(/404/);
    await expect(generateMetadata(params)).rejects.toThrow(/404/);
  }
  expect(backendFetch).not.toHaveBeenCalled();
  expect(searchCatalog).not.toHaveBeenCalled();
});

test('sitemap metadata accepts UUID cursors supported by the API and normalizes case', async () => {
  for (const after of [
    '00000000-0000-0000-0000-000000000000',
    'A1234567-ABCD-7ABC-9DEF-0123456789AF',
    'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
  ]) {
    const meta = await generateMetadata({
      searchParams: Promise.resolve({ after }),
    });
    expect(meta.alternates?.canonical).toBe(
      site + '/sitemap?after=' + after.toLowerCase(),
    );
  }
});
