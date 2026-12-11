import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import DirectoryPage, { generateMetadata as directoryMetadata } from './page';
import ProfilePage, { generateMetadata } from './[id]/page';
import { backendFetch } from '../../lib/backend';
import { publicProfessionals, site } from '../../lib/server';

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => new Map(),
}));
vi.mock('../../lib/backend', () => ({ backendFetch: vi.fn() }));
const backend = vi.mocked(backendFetch);
const regions = [
  { code: 'moscow', name: 'Москва' },
  { code: 'tatarstan', name: 'Татарстан' },
];
const profile = {
  id: '54e9bb2a-2bdc-4095-9538-ff28aee01af2',
  kind: 'agency',
  name: 'Восток',
  imageId: 'logo',
  regionCodes: ['moscow', 'tatarstan'],
  services: ['buy'],
  specializations: ['new_build'],
  districts: [{ regionCode: 'moscow', name: 'Арбат' }],
  publicInn: '7707083893',
  listingCount: 14,
  rating: 4.5,
  reviewCount: 12,
};
function href(name: string | RegExp) {
  return new URL(
    screen.getByRole('link', { name }).getAttribute('href')!,
    'https://raui.example',
  );
}
afterEach(() => {
  cleanup();
  backend.mockReset();
});

test.each([
  { counts: { agent: 0, agency: 0 }, index: false },
  { counts: { agent: 2, agency: 0 }, index: true },
  { counts: { agent: 0, agency: 2 }, index: true },
  { counts: null, index: false },
])(
  'only indexes the national directory when public inventory is confirmed ($counts)',
  async ({ counts, index }) => {
    backend.mockResolvedValue(
      counts
        ? Response.json({ counts, items: [], hasMore: false })
        : new Response(null, { status: 503 }),
    );

    const metadata = await directoryMetadata({
      searchParams: Promise.resolve({}),
    });

    expect(metadata.alternates?.canonical).toBe(site + '/professionals');
    expect(metadata.robots).toEqual({ index, follow: true });
    expect(backend.mock.calls.map(([path]) => path)).toEqual([
      '/v1/search/professionals?kind=agent&page=1',
    ]);
  },
);

test.each([
  { kind: 'agency' },
  { role: 'agent' },
  { region: 'moscow' },
  { q: 'Анна' },
  { service: 'buy' },
  { specialization: 'new_build' },
  { district: 'Арбат' },
  { page: '2' },
  { sort: 'rating' },
  { kind: ['agent', 'agency'] },
])(
  'uses the national canonical URL for directory variants (%j)',
  async (params) => {
    const metadata = await directoryMetadata({
      searchParams: Promise.resolve(params),
    });

    expect(metadata.alternates?.canonical).toBe(site + '/professionals');
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(backend).not.toHaveBeenCalled();
  },
);

test('filtering, pagination, tabs, profile navigation and reset retain the intended directory scope', async () => {
  const filters = {
    q: '7707083893',
    service: 'buy',
    specialization: 'new_build',
    district: 'Арбат',
  };
  const query = { ...filters, region: 'moscow', kind: 'agency', page: '2' };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.startsWith('/v1/search/professionals?')) {
      expect(
        Object.fromEntries(new URL(path, 'https://raui.example').searchParams),
      ).toEqual({
        ...filters,
        regionCode: 'moscow',
        kind: 'agency',
        page: '2',
      });
      return Response.json({
        items: [profile],
        hasMore: true,
        counts: { agent: 3, agency: 30 },
      });
    }
    if (path === '/v1/search/professionals/' + profile.id + '/reviews?page=1')
      return Response.json({
        items: [
          {
            id: 'review',
            rating: 5,
            text: 'Быстро нашли квартиру.',
            authorName: 'Анна',
            createdAt: '2026-11-20T09:00:00Z',
          },
        ],
        rating: 4.5,
        reviewCount: 12,
        page: 1,
        hasMore: true,
      });
    if (path.startsWith('/v1/search/professionals/' + profile.id))
      return Response.json({
        ...profile,
        listings: [
          {
            id: 'active',
            title: 'Квартира на Арбате',
            media: [],
            attributes: {},
            deal_type: 'sale',
            price: 1000000,
            address: 'Москва',
          },
        ],
        listingCount: 14,
        listingPageCount: 2,
        listingCountsByRegion: {},
      });
    throw Error(path);
  });
  const view = render(
    await DirectoryPage({ searchParams: Promise.resolve(query) }),
  );
  expect(
    screen.getByRole<HTMLInputElement>('searchbox', {
      name: 'Название или ИНН агентства',
    }).value,
  ).toBe(filters.q);
  expect(
    screen.getByRole<HTMLSelectElement>('combobox', { name: 'Специализация' })
      .value,
  ).toBe('new_build');
  expect(
    screen.getByAltText('Логотип агентства').getAttribute('src'),
  ).toContain('/' + profile.id + '/image/logo');
  expect(Object.fromEntries(href(/Агенты\s*3/).searchParams)).toEqual({
    ...filters,
    region: 'moscow',
    kind: 'agent',
  });
  expect(Object.fromEntries(href('Следующая').searchParams)).toEqual({
    ...query,
    page: '3',
  });
  expect(Object.fromEntries(href('Сбросить фильтры').searchParams)).toEqual({
    kind: 'agency',
    region: 'moscow',
  });
  const listingLink = href('Активные объявления (14)');
  expect(listingLink.hash).toBe('#professional-listings');
  expect(listingLink.searchParams.has('region')).toBe(false);
  const target = href('Восток');
  expect(target.pathname).toBe('/professionals/' + profile.id);
  view.unmount();
  render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve(Object.fromEntries(target.searchParams)),
    }),
  );
  const listings = href('Активные объявления (14)');
  expect(listings.hash).toBe('#professional-listings');
  expect(listings.searchParams.has('region')).toBe(false);
  expect(
    screen
      .getByRole('link', { name: 'Квартира на Арбате' })
      .getAttribute('href'),
  ).toBe('/listings/active');
  expect(screen.getByText('Средняя оценка 4,5 из 5.')).toBeTruthy();
  expect(screen.getByText('Быстро нашли квартиру.')).toBeTruthy();
  const canonical = site + '/professionals/' + profile.id;
  const metadata = await generateMetadata({
    params: Promise.resolve({ id: profile.id }),
    searchParams: Promise.resolve(Object.fromEntries(target.searchParams)),
  });
  expect(metadata.alternates?.canonical).toBe(canonical);
  expect(metadata.title).toContain(profile.name);
  const graph = JSON.parse(
    document.querySelector('script[type="application/ld+json"]')!.textContent!,
  )['@graph'];
  expect(graph).toContainEqual(
    expect.objectContaining({
      '@type': 'RealEstateAgent',
      name: profile.name,
      url: canonical,
    }),
  );
  expect(graph).toContainEqual(
    expect.objectContaining({
      '@type': 'AggregateRating',
      ratingValue: 4.5,
      reviewCount: 12,
    }),
  );
  expect(graph).toContainEqual(
    expect.objectContaining({
      '@type': 'Review',
      reviewBody: 'Быстро нашли квартиру.',
      author: { '@type': 'Person', name: 'Анна' },
      itemReviewed: { '@id': canonical + '#professional' },
    }),
  );
  expect(href('Следующие отзывы').searchParams.get('reviewsPage')).toBe('2');
  expect(screen.getByText('7707083893')).toBeTruthy();
  expect(screen.getByText('Покупка')).toBeTruthy();
  expect(screen.getByText('Новостройки')).toBeTruthy();
  expect(screen.getByText('Арбат (Москва)')).toBeTruthy();
  expect(Object.fromEntries(href('Агенты и агентства').searchParams)).toEqual(
    query,
  );
  const otherRegion = href('Татарстан (0)');
  expect(otherRegion.searchParams.get('region')).toBe('tatarstan');
  expect(otherRegion.searchParams.get('from')).toBe(
    target.searchParams.get('from'),
  );
});

test('agent lookup ignores invalid options and distinguishes zero matches from a failed directory read', async () => {
  let offline = false;
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    const query = new URL(path, 'https://raui.example').searchParams;
    expect(Object.fromEntries(query)).toEqual({
      kind: 'agent',
      page: '1',
      q: 'Анна',
    });
    return offline
      ? new Response(null, { status: 503 })
      : Response.json({
          items: [],
          hasMore: false,
          counts: { agent: 0, agency: 0 },
        });
  });
  const searchParams = Promise.resolve({
    q: '  Анна ',
    specialization: ['new_build'],
    service: 'unknown',
    page: '-2',
  });
  const view = render(await DirectoryPage({ searchParams }));
  expect(screen.getByRole('searchbox', { name: 'ФИО агента' })).toBeTruthy();
  expect(screen.getByText('По этому запросу ничего не найдено.')).toBeTruthy();
  view.unmount();
  offline = true;
  render(await DirectoryPage({ searchParams }));
  expect(
    screen.getByText('Каталог специалистов временно недоступен.'),
  ).toBeTruthy();
});
test('homepage overview keeps its compact region-only request', async () => {
  backend.mockResolvedValue(
    Response.json({
      items: [],
      counts: { agent: 0, agency: 0 },
      hasMore: false,
    }),
  );
  await publicProfessionals('moscow');
  expect(backend.mock.calls[0]?.[0]).toBe(
    '/v1/search/professionals?regionCode=moscow',
  );
});

test('a person with no published reviews has a public identity without review markup', async () => {
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({
        items: [],
        reviewCount: 0,
        rating: null,
        page: 1,
        hasMore: false,
      });
    return Response.json({
      ...profile,
      kind: 'agent',
      name: 'Иван <Петров>',
      rating: null,
      reviewCount: 0,
      listings: [],
      listingPageCount: 1,
      listingCountsByRegion: {},
    });
  });
  render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({}),
    }),
  );
  const markup = document.querySelector(
    'script[type="application/ld+json"]',
  )!.textContent!;
  expect(markup).not.toContain('<');
  const metadata = await generateMetadata({
    params: Promise.resolve({ id: profile.id }),
    searchParams: Promise.resolve({ region: 'moscow', page: '2' }),
  });
  expect(metadata.alternates?.canonical).toBe(
    site + '/professionals/' + profile.id,
  );
  expect(JSON.parse(markup)['@graph']).toContainEqual(
    expect.objectContaining({ '@type': 'Person', name: 'Иван <Петров>' }),
  );
  expect(markup).not.toMatch(/"@type":"(?:Review|AggregateRating)"/);
});

test('a review list outage keeps the known rating and the active inventory available', async () => {
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?')) return new Response(null, { status: 503 });
    return Response.json({
      ...profile,
      listingCount: 0,
      listingPageCount: 1,
      listingCountsByRegion: {},
      listings: [],
    });
  });
  render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({}),
    }),
  );
  expect(screen.getByText('Средняя оценка 4,5 из 5.')).toBeTruthy();
  expect(screen.getByText('Не удалось загрузить отзывы.')).toBeTruthy();
  const schema = document.querySelector(
    'script[type="application/ld+json"]',
  )!.textContent!;
  expect(schema).not.toMatch(/"@type":"(?:Review|AggregateRating)"/);
  expect(href('Активные объявления (0)').hash).toBe('#professional-listings');
});
