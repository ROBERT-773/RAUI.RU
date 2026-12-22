import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import DirectoryPage, { generateMetadata as directoryMetadata } from './page';
import ProfilePage, { generateMetadata } from './[id]/page';
import { backendFetch } from '../../lib/backend';
import { publicProfessionals, site } from '../../lib/server';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'directory-test' }),
  cookies: async () => new Map(),
}));
vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ replace: vi.fn() }),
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
  ['agency', 'https://agency.example/', true],
  ['agency', 'https://hidden:login@agency.example/', false],
  ['agent', 'https://agent.example/', true],
  ['agent', null, false],
] as const)(
  'directory and profile only mark up visible details for %s with website %s',
  async (kind, websiteUrl, pictured) => {
    const imageId = pictured ? '48a8d300-6d3d-4850-a48a-56142522478c' : null;
    const entry = {
      ...profile,
      kind,
      imageId,
      websiteUrl,
      name: kind === 'agency' ? 'Дом & офис' : 'Марина Орлова',
      officeAddresses: ['Москва, ул. Арбат, 8'],
      // The public API does not expose these. Extra fields must never leak to crawlers.
      email: 'private@example.test',
      phone: '+79999999999',
      contacts: { telephone: '+79999999999' },
      avatarUrl: 'https://hidden.example/photo.webp',
    };
    backend.mockImplementation(async (path) => {
      if (path === '/v1/regions') return Response.json({ items: regions });
      if (path.includes('/reviews?') || path.includes('/team?'))
        return Response.json({
          items: [],
          total: 0,
          reviewCount: 0,
          rating: null,
        });
      if (path.startsWith('/v1/search/professionals?'))
        return Response.json({
          items: [entry],
          hasMore: false,
          counts: { agent: 1, agency: 1 },
        });
      return Response.json({
        ...entry,
        listings: [],
        listingPageCount: 1,
        listingCountsByRegion: {},
      });
    });
    const canonical = site + '/professionals/' + profile.id;
    const image =
      site + '/api/v1/search/professionals/' + profile.id + '/image/' + imageId;
    const expected = {
      '@id': canonical + '#professional',
      '@type':
        kind === 'agency' ? ['Organization', 'RealEstateAgent'] : 'Person',
      name: entry.name,
      url: canonical,
      address: entry.officeAddresses,
      ...(kind === 'agent' && { jobTitle: 'Агент по недвижимости' }),
      ...(pictured && { image }),
      ...(pictured && kind === 'agency' && { logo: image }),
      ...(websiteUrl === 'https://agency.example/' && { sameAs: websiteUrl }),
    };
    function readPage(heading: string, breadcrumbLabels: string[]) {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(
        screen.getByRole('heading', { level: 1, name: heading }),
      ).toBeTruthy();
      const trail = screen.getByRole('navigation', { name: 'Хлебные крошки' });
      expect(
        trail.querySelector('[itemtype="https://schema.org/BreadcrumbList"]'),
      ).toBeTruthy();
      expect(
        within(trail)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(breadcrumbLabels);
      const script = document.querySelector<HTMLScriptElement>(
        'script[type="application/ld+json"]',
      )!;
      expect(script.nonce).toBe('directory-test');
      expect(script.textContent).not.toMatch(
        /private@|79999999999|hidden|agent\.example|secret-query/,
      );
      return JSON.parse(script.textContent!);
    }

    const directoryProps = {
      searchParams: Promise.resolve({ kind, q: 'secret-query' }),
    };
    const directory = render(await DirectoryPage(directoryProps));
    const list = readPage('Агенты и агентства', ['Главная', 'Специалисты']);
    expect(list['@type']).toBe('ItemList');
    expect(list.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, item: expected },
    ]);
    const catalogTags = await directoryMetadata(directoryProps);
    expect(catalogTags.openGraph?.url).toBe(site + '/professionals');
    expect(JSON.stringify(catalogTags)).not.toContain('secret-query');
    directory.unmount();

    const props = {
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({
        from: 'q=secret-query',
        region: 'moscow',
      }),
    };
    render(await ProfilePage(props));
    const graph = readPage(entry.name, ['Главная', 'Специалисты', entry.name])[
      '@graph'
    ];
    expect(graph).toContainEqual(expected);
    expect(href('Специалисты').pathname).toBe('/professionals');
    expect(href('Специалисты').search).toBe('');
    const metadata = await generateMetadata(props);
    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.openGraph?.url).toBe(canonical);
    expect(metadata.openGraph?.images).toEqual(
      pictured
        ? [{ url: image, alt: entry.name }]
        : [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
    );
    expect(JSON.stringify(metadata)).not.toMatch(
      /private@|79999999999|hidden|secret-query/,
    );
  },
);

test('public agent experience is visible in both directory layouts and in the profile', async () => {
  const agent = {
    ...profile,
    kind: 'agent',
    name: 'Анна Орлова',
    experienceYears: 9,
    registeredMonth: '2023-02',
    listings: [],
    listingPageCount: 1,
    listingCountsByRegion: {},
  };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?')) return Response.json({ items: [] });
    if (path.startsWith('/v1/search/professionals/' + profile.id))
      return Response.json(agent);
    return Response.json({
      items: [
        path.includes('kind=agent')
          ? agent
          : { ...profile, experienceYears: agent.experienceYears },
      ],
      counts: { agent: 1, agency: 1 },
      hasMore: false,
    });
  });

  const label = 'В недвижимости 9 лет';
  for (const layout of ['list', 'tiles']) {
    const view = render(
      await DirectoryPage({
        searchParams: Promise.resolve({ kind: 'agent', layout }),
      }),
    );
    expect(screen.getByText(label)).toBeTruthy();
    expect(view.container.querySelector('time')?.dateTime).toBe('2023-02');
    view.unmount();
  }
  const detail = render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({}),
    }),
  );
  expect(screen.getByText(label)).toBeTruthy();
  detail.unmount();

  render(
    await DirectoryPage({ searchParams: Promise.resolve({ kind: 'agency' }) }),
  );
  expect(screen.queryByText(label)).toBeNull();
});

test('agent rows and tiles show the selected public workplace first and link to the full agent profile', async () => {
  const selected = {
    id: '729594ed-5642-4e16-a26d-c6c76c98166c',
    name: 'Фильтрованное агентство',
  };
  const second = {
    id: 'ec6903d8-470c-4bdf-b953-472de25c5f96',
    name: 'Бюро сопровождения сделок и консультирования по недвижимости',
  };
  const agent = {
    ...profile,
    kind: 'agent',
    name: 'Анна Орлова',
    agencies: [selected, second],
    agencyCount: 3,
  };
  const unaffiliated = {
    ...agent,
    id: 'e77bffcd-4641-4f92-9b48-19be66582d5d',
    name: 'Агент без агентства',
    agencies: [],
    agencyCount: 0,
  };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    const params = new URL(path, 'https://raui.example').searchParams;
    const isAgency = params.get('kind') === 'agency';
    return Response.json({
      items: isAgency
        ? [{ ...profile, agencies: [second], agencyCount: 1 }]
        : params.has('agency')
          ? [agent]
          : [agent, unaffiliated],
      counts: { agent: 2, agency: 1 },
      agencyFilter: selected,
      hasMore: false,
    });
  });

  const query = { kind: 'agent', region: 'all' };
  const { rerender } = render(
    await DirectoryPage({ searchParams: Promise.resolve(query) }),
  );
  function expectAffiliations(agency: string | null) {
    const work = screen.getByRole('list', { name: 'Агентства риелтора' });
    expect(screen.queryByText('Агент по недвижимости')).toBeNull();
    expect(
      within(work)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([selected.name, second.name, 'Ещё 1 в профиле']);
    expect(within(work).queryByRole('link')).toBeNull();
    const agentHref = href(agent.name);
    expect(agentHref.pathname).toBe('/professionals/' + agent.id);
    expect(
      new URLSearchParams(agentHref.searchParams.get('from') ?? '').get(
        'agency',
      ),
    ).toBe(agency);
  }
  expectAffiliations(null);
  expect(screen.getByRole('link', { name: unaffiliated.name })).toBeTruthy();
  rerender(
    await DirectoryPage({
      searchParams: Promise.resolve({
        ...query,
        agency: selected.id,
        layout: 'tiles',
      }),
    }),
  );
  expectAffiliations(selected.id);
  rerender(
    await DirectoryPage({ searchParams: Promise.resolve({ kind: 'agency' }) }),
  );
  expect(screen.queryByRole('list', { name: 'Агентства риелтора' })).toBeNull();
});

test.each(['agent', 'agency'] as const)(
  'only list rows quote published review excerpts for %s profiles',
  async (kind) => {
    const text = 'Понравилась работа. <img src="quote-test.png">';
    const listed = {
      ...profile,
      kind,
      showRating: false,
      rating: 4.5,
      reviewCount: 1,
      writtenReviewCount: 1,
      reviewExcerpt: `  ${text}  `,
    };
    const scoreOnly = {
      ...listed,
      id: '729594ed-5642-4e16-a26d-c6c76c98166c',
      name: 'Профиль без текстовых отзывов',
      imageId: null,
      showRating: true,
      rating: 3,
      writtenReviewCount: 0,
      reviewExcerpt: null,
    };
    backend.mockImplementation(async (path) =>
      path === '/v1/regions'
        ? Response.json({ items: regions })
        : Response.json({
            items: [listed, scoreOnly],
            counts: { agent: 2, agency: 2 },
            hasMore: false,
          }),
    );

    const { container, rerender } = render(
      await DirectoryPage({ searchParams: Promise.resolve({ kind }) }),
    );
    const quoted = container.querySelectorAll('q');
    expect(quoted).toHaveLength(1);
    expect(quoted[0]?.textContent).toBe(text);
    expect(quoted[0]?.querySelector('img')).toBeNull();
    expect(screen.queryByText('4,5 из 5')).toBeNull();
    expect(href('Отзывы: 1').hash).toBe('#professional-reviews');
    expect(screen.getByText('3 из 5')).toBeTruthy();

    rerender(
      await DirectoryPage({
        searchParams: Promise.resolve({ kind, layout: 'tiles' }),
      }),
    );
    expect(container.querySelector('q')).toBeNull();
    expect(href('Отзывы: 1').hash).toBe('#professional-reviews');
  },
);

test('switching list and tiles preserves the same page, filters and profile return target', async () => {
  const first = { ...profile, kind: 'agent', name: 'Анна Орлова' } as const;
  const second = {
    ...first,
    id: '729594ed-5642-4e16-a26d-c6c76c98166c',
    name: 'Анна Крылова',
    imageId: null,
    reviewCount: 0,
    rating: null,
  };
  const location = {
    kind: 'agent',
    region: 'all',
    q: 'Анна',
    service: 'buy',
    district: 'Арбат',
    agency: '22222222-2222-4222-8222-222222222222',
    page: '2',
  };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({ items: [], reviewCount: 12, rating: 4.5 });
    if (path.startsWith('/v1/search/professionals/' + first.id))
      return Response.json({
        ...first,
        listings: [],
        listingPageCount: 1,
        listingCountsByRegion: {},
      });
    const url = new URL(path, 'https://raui.example');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      kind: 'agent',
      q: 'Анна',
      service: 'buy',
      district: 'Арбат',
      agency: location.agency,
      page: '2',
    });
    return Response.json({
      items: [first, second],
      counts: { agent: 17, agency: 2 },
      hasMore: true,
      agencyFilter: { id: location.agency, name: 'Риелторское бюро' },
    });
  });
  const view = render(
    await DirectoryPage({ searchParams: Promise.resolve(location) }),
  );
  function showSameProfiles() {
    expect(screen.getByRole('link', { name: first.name }).id).toBe(
      'professional-result-' + first.id,
    );
    const plain = within(
      screen.getByRole('region', { name: 'Агенты без фото' }),
    );
    expect(plain.getByRole('link', { name: second.name })).toBeTruthy();
    expect(plain.getByText('Пока нет отзывов')).toBeTruthy();
    expect(screen.getByText('4,5 из 5')).toBeTruthy();
  }
  showSameProfiles();
  expect(
    screen.getByRole('link', { name: 'Список', current: 'page' }),
  ).toBeTruthy();
  const tiles = Object.fromEntries(href('Плитки').searchParams);
  expect(tiles).toEqual({ ...location, layout: 'tiles' });
  view.unmount();
  const tileView = render(
    await DirectoryPage({ searchParams: Promise.resolve(tiles) }),
  );
  showSameProfiles();
  expect(
    screen.getByRole('link', { name: 'Плитки', current: 'page' }),
  ).toBeTruthy();
  expect(Object.fromEntries(href('Список').searchParams)).toEqual(location);
  expect(href('Следующая').searchParams.get('layout')).toBe('tiles');
  expect(href('Следующая').searchParams.get('agency')).toBe(location.agency);
  expect(href('Сбросить фильтры').searchParams.get('layout')).toBe('tiles');
  expect(href('Сбросить фильтры').searchParams.has('agency')).toBe(false);
  expect(href(/Агентства\s*2/).searchParams.get('layout')).toBe('tiles');
  expect(href(/Агентства\s*2/).searchParams.has('agency')).toBe(false);
  const form = screen.getByRole<HTMLFormElement>('form', {
    name: 'Найти специалиста',
  });
  expect(new FormData(form).get('layout')).toBe('tiles');
  expect(new FormData(form).get('agency')).toBe(location.agency);
  expect(
    within(form).getByRole('button', { name: 'Агентство Риелторское бюро' }),
  ).toBeTruthy();
  const profileLink = href(first.name);
  const reviewsLink = href('Отзывы: 12');
  const compose = href('Оценить и оставить отзыв · ' + first.name);
  expect(compose.searchParams.get('review')).toBe('1');
  expect(compose.hash).toBe('#professional-review-form');
  expect(reviewsLink.hash).toBe('#professional-reviews');
  expect(screen.getByRole('link', { name: 'Отзывы: 12' }).id).toBe(
    'professional-result-reviews-' + first.id,
  );
  tileView.unmount();
  const profileView = render(
    await ProfilePage({
      params: Promise.resolve({ id: first.id }),
      searchParams: Promise.resolve(
        Object.fromEntries(profileLink.searchParams),
      ),
    }),
  );
  const back = href('Агенты и агентства');
  expect(screen.queryByRole('group', { name: 'Оцените агента' })).toBeNull();
  expect(Object.fromEntries(back.searchParams)).toEqual(tiles);
  expect(back.hash).toBe('#professional-result-' + first.id);
  profileView.unmount();
  const reviewsView = render(
    await ProfilePage({
      params: Promise.resolve({ id: first.id }),
      searchParams: Promise.resolve(
        Object.fromEntries(reviewsLink.searchParams),
      ),
    }),
  );
  const reviewsBack = href('Агенты и агентства');
  expect(Object.fromEntries(reviewsBack.searchParams)).toEqual(tiles);
  expect(reviewsBack.hash).toBe('#professional-result-reviews-' + first.id);
  reviewsView.unmount();
  render(
    await ProfilePage({
      params: Promise.resolve({ id: first.id }),
      searchParams: Promise.resolve(Object.fromEntries(compose.searchParams)),
    }),
  );
  expect(screen.getByRole('group', { name: 'Оцените агента' })).toBeTruthy();
  const composeBack = href('Агенты и агентства');
  expect(Object.fromEntries(composeBack.searchParams)).toEqual(tiles);
  expect(composeBack.hash).toBe('#professional-result-compose-' + first.id);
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
  { layout: 'tiles' },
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
    region: 'all',
  });
  const listingLink = href('Активные объявления (14)');
  expect(listingLink.hash).toBe('#professional-listings');
  expect(listingLink.searchParams.has('region')).toBe(false);
  const target = href('Восток');
  expect(target.pathname).toBe('/professionals/' + profile.id);
  expect(screen.getByRole('link', { name: 'Восток' }).id).toBe(
    'professional-result-' + profile.id,
  );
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
  expect(href('Квартира на Арбате').pathname).toBe('/listings/active');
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
      '@type': ['Organization', 'RealEstateAgent'],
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
  expect(href('Агенты и агентства').hash).toBe(
    '#professional-result-' + profile.id,
  );
  const otherRegion = href('Татарстан (0)');
  expect(otherRegion.searchParams.get('region')).toBe('tatarstan');
  expect(otherRegion.searchParams.get('from')).toBe(
    target.searchParams.get('from'),
  );
});

test('filtering listings inside a profile keeps an explicit all-regions directory return', async () => {
  const directory = {
    kind: 'agency',
    q: 'Восток',
    service: 'buy',
    region: 'all',
    page: '2',
  };
  const from = new URLSearchParams(directory).toString();
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.startsWith(`/v1/search/professionals/${profile.id}/reviews`))
      return Response.json({ items: [], reviewCount: 0, rating: null });
    return Response.json({
      ...profile,
      listings: [],
      listingPageCount: 1,
      listingCountsByRegion: {},
    });
  });

  render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({ from, region: 'moscow' }),
    }),
  );

  expect(href('Агенты и агентства').pathname).toBe('/professionals');
  expect(Object.fromEntries(href('Агенты и агентства').searchParams)).toEqual(
    directory,
  );
  expect(href('Агенты и агентства').hash).toBe(
    '#professional-result-' + profile.id,
  );
  expect(href('Татарстан (0)').searchParams.get('from')).toBe(from);
});

test.each(['agent', 'agency'])(
  'empty %s directory keeps the filters available and links to listings',
  async (kind) => {
    backend.mockImplementation(async (path) =>
      Response.json(
        path === '/v1/regions'
          ? { items: regions }
          : { items: [], hasMore: false, counts: { agent: 0, agency: 0 } },
      ),
    );
    render(
      await DirectoryPage({
        searchParams: Promise.resolve({ kind, layout: 'tiles' }),
      }),
    );
    expect(
      screen.getByText(
        kind === 'agent'
          ? 'Профилей агентов пока нет'
          : 'Профилей агентств пока нет',
      ),
    ).toBeTruthy();
    const listings = href('Перейти к объявлениям');
    expect(listings.pathname + listings.search).toBe('/search?region=all');
    expect(screen.getByText('Параметры поиска').closest('details')?.open).toBe(
      false,
    );
    expect(screen.queryByText('Сбросить фильтры')).toBeNull();
    expect(screen.queryByText('Плитки')).toBeNull();
  },
);

test.each(['agent', 'agency'])(
  'empty regional %s directory clears region and keeps the selected view',
  async (kind) => {
    backend.mockImplementation(async (path) =>
      Response.json(
        path === '/v1/regions'
          ? { items: regions }
          : { items: [], hasMore: false, counts: { agent: 0, agency: 0 } },
      ),
    );
    render(
      await DirectoryPage({
        searchParams: Promise.resolve({
          kind,
          region: 'moscow',
          layout: 'tiles',
        }),
      }),
    );
    expect(screen.getByText('По этим условиям никого не нашли')).toBeTruthy();
    expect(Object.fromEntries(href('Сбросить фильтры').searchParams)).toEqual({
      kind,
      region: 'all',
      layout: 'tiles',
    });
    expect(screen.queryByText('Перейти к объявлениям')).toBeNull();
  },
);

test('empty out-of-range page goes back to the first result page without losing filters', async () => {
  backend.mockImplementation(async (path) =>
    Response.json(
      path === '/v1/regions'
        ? { items: regions }
        : { items: [], hasMore: false, counts: { agent: 0, agency: 0 } },
    ),
  );
  render(
    await DirectoryPage({
      searchParams: Promise.resolve({
        kind: 'agent',
        district: 'Арбат',
        page: '9',
      }),
    }),
  );
  expect(screen.getByText('На этой странице нет профилей.')).toBeTruthy();
  expect(Object.fromEntries(href('На первую страницу').searchParams)).toEqual({
    kind: 'agent',
    region: 'all',
    district: 'Арбат',
  });
  expect(screen.queryByText('Перейти к объявлениям')).toBeNull();
});

test('retry keeps the selected region, page and query if both APIs are down', async () => {
  backend.mockImplementation(async () => new Response(null, { status: 503 }));
  const query = {
    region: 'moscow',
    kind: 'agency',
    layout: 'tiles',
    page: '2',
    q: 'Восток',
  };
  render(await DirectoryPage({ searchParams: Promise.resolve(query) }));
  expect(Object.fromEntries(href('Повторить запрос').searchParams)).toEqual(
    query,
  );
  expect(
    screen.getByRole<HTMLSelectElement>('combobox', { name: 'Регион' }).value,
  ).toBe(query.region);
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
  expect(screen.getByText('По этим условиям никого не нашли')).toBeTruthy();
  expect(href('Сбросить фильтры').searchParams.has('q')).toBe(false);
  expect(
    screen
      .getByRole('form', { name: 'Найти специалиста' })
      .getAttribute('action'),
  ).toBe('/professionals#professional-results');
  expect(document.getElementById('professional-results')?.tabIndex).toBe(-1);
  view.unmount();
  offline = true;
  render(await DirectoryPage({ searchParams }));
  expect(href('Повторить запрос').searchParams.get('q')).toBe('Анна');
  expect(screen.queryByText('По этим условиям никого не нашли')).toBeNull();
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

test('a public profile links only to published certificate metadata and downloads PDF documents', async () => {
  const visible = '63c935d6-dbd2-443c-9037-b34d3ba057e3';
  const hidden = '7ebb18fb-5981-4d2e-932c-c2d4806a6e16';
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?')) return new Response(null, { status: 503 });
    return Response.json({
      ...profile,
      kind: 'agent',
      certificates: [visible, hidden],
      certificateDocuments: [
        {
          id: visible,
          published: true,
          mediaType: 'application/pdf',
          title: 'Открытый диплом',
        },
        {
          id: hidden,
          published: false,
          mediaType: 'image/webp',
          title: 'Закрытый документ',
        },
      ],
      listings: [],
      listingCount: 0,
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
  const section = within(
    screen.getByRole('region', { name: 'Дипломы и сертификаты' }),
  );
  const link = section.getByRole('link', { name: 'Открытый диплом' });
  expect(link.getAttribute('download')).toBe('certificate.pdf');
  expect(link.getAttribute('href')).toBe(
    '/api/v1/search/professionals/' + profile.id + '/certificates/' + visible,
  );
  expect(section.queryByText('Закрытый документ')).toBeNull();
  expect(section.getAllByRole('link')).toHaveLength(1);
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

test('a rating without text changes the average and total while only written reviews appear in the list', async () => {
  const summary = {
    ...profile,
    kind: 'agent',
    reviewCount: 2,
    writtenReviewCount: 1,
    rating: 4,
  };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({
        rating: 4,
        reviewCount: 2,
        writtenReviewCount: 1,
        items: [
          {
            id: 'written',
            rating: 5,
            text: 'Хорошо прошёл показ.',
            authorName: 'Анна',
            createdAt: '2026-12-10T12:00:00Z',
          },
        ],
        hasMore: false,
      });
    if (path.startsWith('/v1/search/professionals?'))
      return Response.json({
        counts: { agent: 1, agency: 0 },
        items: [summary],
        hasMore: false,
      });
    return Response.json({
      ...summary,
      listings: [],
      listingCount: 0,
      listingPageCount: 1,
      listingCountsByRegion: {},
    });
  });
  const catalog = render(
    await DirectoryPage({ searchParams: Promise.resolve({}) }),
  );
  expect(screen.getByText('Оценки: 2')).toBeTruthy();
  expect(href('Отзывы: 1').hash).toBe('#professional-reviews');
  catalog.unmount();
  const props = {
    params: Promise.resolve({ id: profile.id }),
    searchParams: Promise.resolve({}),
  };
  const metadata = await generateMetadata(props);
  expect(metadata.description).toMatch(/Оценок — 2\. Отзывов клиентов — 1\./);
  render(await ProfilePage(props));
  expect(screen.getByText('Средняя оценка 4 из 5.')).toBeTruthy();
  expect(screen.getByText('Оценки: 2 · Отзывы: 1')).toBeTruthy();
  expect(screen.getByText('Хорошо прошёл показ.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Следующие отзывы' })).toBeNull();
  const graph = JSON.parse(
    document.querySelector('script[type="application/ld+json"]')!.textContent!,
  )['@graph'];
  expect(graph).toContainEqual(
    expect.objectContaining({
      '@type': 'AggregateRating',
      ratingValue: 4,
      ratingCount: 2,
      reviewCount: 1,
    }),
  );
  expect(
    graph.filter((item: { '@type': string }) => item['@type'] === 'Review'),
  ).toHaveLength(1);
});

test('a profile with only a numeric rating shows its aggregate and no individual review', async () => {
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({
        items: [],
        rating: 5,
        reviewCount: 1,
        writtenReviewCount: 0,
      });
    return Response.json({
      ...profile,
      kind: 'agent',
      listings: [],
      listingCount: 0,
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
  expect(screen.getByText('Средняя оценка 5 из 5.')).toBeTruthy();
  expect(screen.getByText('Оценки: 1 · Отзывы: 0')).toBeTruthy();
  const graph = JSON.parse(
    document.querySelector('script[type="application/ld+json"]')!.textContent!,
  )['@graph'];
  expect(graph).toContainEqual(
    expect.objectContaining({
      '@type': 'AggregateRating',
      ratingCount: 1,
      reviewCount: 0,
    }),
  );
  expect(
    graph.filter((item: { '@type': string }) => item['@type'] === 'Review'),
  ).toHaveLength(0);
});

test.each([1, 0, undefined])(
  'a hidden aggregate stays private with an old written-review count of %s',
  async (writtenReviewCount) => {
    const summary = {
      ...profile,
      kind: 'agent',
      showRating: false,
      rating: 4,
      reviewCount: 2,
      writtenReviewCount,
    };
    backend.mockImplementation(async (path) => {
      if (path === '/v1/regions') return Response.json({ items: regions });
      if (path.includes('/reviews?'))
        return Response.json({
          rating: 4,
          reviewCount: 2,
          writtenReviewCount,
          items:
            writtenReviewCount === 0
              ? []
              : [
                  {
                    id: 'public-written',
                    rating: 5,
                    text: 'Всё объяснили на показе.',
                    authorName: 'Анна',
                    createdAt: '2026-12-10T12:00:00Z',
                  },
                ],
          hasMore: false,
        });
      if (path.startsWith('/v1/search/professionals?'))
        return Response.json({
          counts: { agent: 1, agency: 0 },
          items: [summary],
          hasMore: false,
        });
      return Response.json({
        ...summary,
        listings: [],
        listingCount: 0,
        listingPageCount: 1,
        listingCountsByRegion: {},
      });
    });
    const directory = render(
      await DirectoryPage({ searchParams: Promise.resolve({}) }),
    );
    expect(screen.queryByText('4 из 5')).toBeNull();
    expect(screen.queryByText('Оценки: 2')).toBeNull();
    if (writtenReviewCount === 1) {
      expect(href('Отзывы: 1').hash).toBe('#professional-reviews');
    } else {
      expect(screen.queryByRole('link', { name: /Отзывы:/ })).toBeNull();
      if (writtenReviewCount === 0)
        expect(screen.getByText('Пока нет отзывов')).toBeTruthy();
    }
    directory.unmount();
    const props = {
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({}),
    };
    const metadata = await generateMetadata(props);
    if (writtenReviewCount === 1)
      expect(metadata.description).toMatch(/Отзывов клиентов — 1/);
    else expect(metadata.description).not.toContain('Отзывов клиентов —');
    expect(metadata.description).not.toContain('Оценок —');
    render(await ProfilePage(props));
    expect(screen.queryByText(/Средняя оценка/)).toBeNull();
    expect(screen.queryByText(/Оценки: 2/)).toBeNull();
    const reviews = within(
      screen.getByRole('region', { name: 'Рейтинг и отзывы клиентов' }),
    );
    if (writtenReviewCount === undefined) {
      expect(reviews.queryByText(/Отзывы:/)).toBeNull();
    } else {
      expect(reviews.getByText('Отзывы: ' + writtenReviewCount)).toBeTruthy();
    }
    if (writtenReviewCount !== 0) {
      expect(reviews.getByText('Всё объяснили на показе.')).toBeTruthy();
      expect(reviews.getByText('5 из 5')).toBeTruthy();
    }
    expect(
      document.querySelector('script[type="application/ld+json"]')!.textContent,
    ).not.toContain('AggregateRating');
  },
);

test('opening a team member preserves the search page, directory context and focus target', async () => {
  const member = {
    id: '729594ed-5642-4e16-a26d-c6c76c98166c',
    kind: 'agent',
    name: 'Ёлкина Анна',
    imageId: null,
    rating: null,
    reviewCount: 2,
    writtenReviewCount: 2,
  };
  const another = {
    id: 'b3e50505-22c6-437b-b17e-9ab5d3eb6583',
    name: 'Другое агентство',
  };
  const directory = new URLSearchParams({
    kind: 'agency',
    q: 'Восток',
    region: 'all',
    page: '2',
  }).toString();
  const location = {
    from: directory,
    region: 'tatarstan',
    deal: 'sale',
    page: '2',
    reviewsPage: '3',
    teamQ: 'елкина',
    teamPage: '2',
  };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({ items: [], reviewCount: 0, rating: null });
    if (path.includes('/team?')) {
      expect(path).toBe(
        '/v1/search/professionals/' +
          profile.id +
          '/team?' +
          new URLSearchParams({ page: '2', q: 'елкина' }),
      );
      return Response.json({
        items: [member],
        total: 14,
        matched: 13,
        page: 2,
        hasMore: false,
      });
    }
    return Response.json({
      ...(path.includes(member.id)
        ? {
            ...member,
            agencies: [another, { id: profile.id, name: profile.name }],
            regionCodes: ['moscow'],
          }
        : profile),
      listings: [],
      listingCount: 0,
      listingPageCount: 2,
      listingCountsByRegion: {},
    });
  });
  const view = render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve(location),
    }),
  );
  const team = within(
    screen.getByRole('region', { name: 'Команда агентства' }),
  );
  expect(
    team.getByRole<HTMLInputElement>('searchbox', { name: 'Найти в команде' })
      .value,
  ).toBe('елкина');
  expect(team.getByText('14 сотрудников')).toBeTruthy();
  expect(team.getByText('Найдено: 13')).toBeTruthy();
  expect(team.getByText('Отзывы: 2')).toBeTruthy();
  expect(
    team.getByRole('heading', { name: 'Сотрудники без фото' }),
  ).toBeTruthy();
  const previous = new URL(
    team.getByRole('link', { name: 'Предыдущая' }).getAttribute('href')!,
    'https://raui.example',
  );
  expect(previous.searchParams.get('teamPage')).toBeNull();
  expect(previous.searchParams.get('teamQ')).toBe('елкина');
  const memberLink = href('Ёлкина Анна');
  const target = 'agency-team-member-' + member.id;
  expect(team.getByRole('link', { name: member.name }).id).toBe(target);
  view.unmount();
  render(
    await ProfilePage({
      params: Promise.resolve({ id: member.id }),
      searchParams: Promise.resolve(
        Object.fromEntries(memberLink.searchParams),
      ),
    }),
  );
  const back = href('К команде агентства');
  expect(back.pathname).toBe('/professionals/' + profile.id);
  expect(back.hash).toBe('#' + target);
  expect(Object.fromEntries(back.searchParams)).toEqual(location);
  expect(href(another.name).pathname).toBe('/professionals/' + another.id);
});

test('listing type, region and pagination keep each other and the originating directory', async () => {
  const listingId = '93ee89b0-85d5-4db4-b0bb-734683ee0f92';
  const from = 'kind=agency&region=all';
  const location = { region: 'moscow', deal: 'rent', page: '2', from };
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?'))
      return Response.json({ items: [], reviewCount: 0, rating: null });
    if (path.includes('/team?')) return new Response(null, { status: 503 });
    const url = new URL(path, 'https://raui.example');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '2',
      deal: 'rent',
      regionCode: 'moscow',
    });
    return Response.json({
      ...profile,
      listingDeals: ['sale', 'rent'],
      listingCount: 28,
      listingPortfolioCount: 52,
      listingPageCount: 3,
      listingCountsByRegion: { moscow: 27, tatarstan: 1 },
      listings: [
        {
          id: listingId,
          title: 'Квартира посуточно',
          media: [],
          attributes: {},
          deal_type: 'short_rent',
          price: 2500,
          address: 'Москва',
        },
      ],
    });
  });
  const props = {
    params: Promise.resolve({ id: profile.id }),
    searchParams: Promise.resolve(location),
  };
  const metadata = await generateMetadata(props);
  expect(metadata.alternates?.canonical).toBe(
    site + '/professionals/' + profile.id,
  );
  expect(metadata.description).toMatch(/Активных объявлений — 52/);
  render(await ProfilePage(props));
  expect(
    Object.fromEntries(href('Активные объявления (52)').searchParams),
  ).toEqual({ from });
  const deals = within(
    screen.getByRole('navigation', { name: 'Тип объявления' }),
  );
  expect(
    deals.getByRole('link', { name: 'Аренда', current: 'page' }),
  ).toBeTruthy();
  expect(Object.fromEntries(href('Продажа').searchParams)).toEqual({
    region: 'moscow',
    deal: 'sale',
    from,
  });
  expect(Object.fromEntries(href('Все').searchParams)).toEqual({
    region: 'moscow',
    from,
  });
  expect(Object.fromEntries(href('Татарстан (1)').searchParams)).toEqual({
    region: 'tatarstan',
    deal: 'rent',
    from,
  });
  for (const label of [
    'Все регионы (28)',
    'Татарстан (1)',
    'Продажа',
    'Предыдущая',
    'Следующая',
  ]) {
    expect(href(label).hash).toBe('#professional-listings');
  }
  expect(Object.fromEntries(href('Следующая').searchParams)).toEqual({
    ...location,
    page: '3',
  });
  const listing = screen.getByRole('link', { name: 'Квартира посуточно' });
  expect(listing.id).toBe('professional-listing-' + listingId);
  expect(
    Object.fromEntries(
      new URLSearchParams(
        href('Квартира посуточно').searchParams.get('professionalFrom')!,
      ),
    ),
  ).toEqual({ ...location, profile: profile.id });
});

test.each([true, false])(
  'profile counts include listings outside the service area (region known: %s)',
  async (known) => {
    backend.mockImplementation(async (path) => {
      if (path === '/v1/regions')
        return Response.json({
          items: [
            { code: 'moscow', name: 'Москва' },
            { code: 'moscow_oblast', name: 'Московская область' },
            { code: 'khakassia', name: 'Республика Хакасия' },
          ],
        });
      if (path.includes('/reviews?'))
        return Response.json({
          items: [],
          reviewCount: 0,
          writtenReviewCount: 0,
          rating: null,
        });
      return Response.json({
        ...profile,
        kind: 'agent',
        regionCodes: ['moscow', 'moscow_oblast'],
        listingCount: 10,
        listingPageCount: 1,
        listingCountsByRegion: {
          moscow: 1,
          moscow_oblast: 8,
          ...(known ? { khakassia: 1 } : {}),
        },
        listings: [
          {
            id: '42',
            title: 'Дом у реки',
            price: 4200000,
            deal_type: 'sale',
            attributes: {},
            media: [],
            address: 'пгт Белый Яр',
          },
        ],
      });
    });
    render(
      await ProfilePage({
        params: Promise.resolve({ id: profile.id }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(href('Выберите объявление').hash).toBe('#professional-listings');
    expect(href('Все регионы (10)').hash).toBe('#professional-listings');
    expect(href('Москва (1)').searchParams.get('region')).toBe('moscow');
    expect(href('Московская область (8)').searchParams.get('region')).toBe(
      'moscow_oblast',
    );
    expect(
      screen.getByRole('region', { name: 'Регионы работы' }).textContent,
    ).not.toContain('Хакасия');
    expect(screen.getByText('пгт Белый Яр')).toBeTruthy();
    if (known) {
      expect(href('Республика Хакасия (1)').searchParams.get('region')).toBe(
        'khakassia',
      );
      expect(screen.queryByText(/Другие регионы/u)).toBeNull();
    } else expect(screen.getByText(/Другие регионы \(1\)/u)).toBeTruthy();
  },
);

test('a direct deal filter can be cleared even when only one type is available', async () => {
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?') || path.includes('/team?'))
      return new Response(null, { status: 503 });
    return Response.json({
      ...profile,
      listingDeals: ['sale'],
      listingCount: 0,
      listingPageCount: 0,
      listingCountsByRegion: {},
      listings: [],
    });
  });
  const props = { params: Promise.resolve({ id: profile.id }) };
  const view = render(
    await ProfilePage({ ...props, searchParams: Promise.resolve({}) }),
  );
  expect(
    screen.queryByRole('navigation', { name: 'Тип объявления' }),
  ).toBeNull();
  view.unmount();
  render(
    await ProfilePage({
      ...props,
      searchParams: Promise.resolve({ deal: 'rent' }),
    }),
  );
  expect(
    screen.getByText('По выбранным условиям пока нет объявлений.'),
  ).toBeTruthy();
  expect(href('Все').searchParams.get('deal')).toBeNull();
});

test.each([
  [4.5, 23, 'Рейтинг 4,5 из 5, 23 оценки', 'inset(0 50% 0 0)'],
  [5, 1, 'Рейтинг 5,0 из 5, 1 оценка', 'inset(0 0% 0 0)'],
  [4.9, 11, 'Рейтинг 4,9 из 5, 11 оценок', 'inset(0 10% 0 0)'],
] as const)(
  'profile cover renders %s with five decorative stars and a separate vote count',
  async (rating, reviewCount, name, clip) => {
    backend.mockImplementation(async (path) => {
      if (path === '/v1/regions') return Response.json({ items: regions });
      if (path.includes('/reviews?'))
        return Response.json({
          rating,
          reviewCount,
          writtenReviewCount: 1,
          items: [],
        });
      return Response.json({
        ...profile,
        kind: 'agent',
        about: 'Агент по аренде',
        officeAddresses: ['Офис № 1'],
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
    const score = screen.getByRole('link', { name });
    expect(score.getAttribute('href')).toBe('#professional-reviews');
    const stars = score.querySelector('[aria-hidden="true"]')!;
    expect(stars.children).toHaveLength(5);
    expect(
      (stars.lastElementChild!.lastElementChild as SVGElement).style.clipPath,
    ).toBe(clip);
    expect(href('Отзывы (1)').hash).toBe('#professional-reviews');
    expect(screen.queryByText(profile.publicInn)).toBeNull();
    expect(screen.getByText('Агент по аренде')).toBeTruthy();
    expect(screen.getByText('Офис № 1')).toBeTruthy();
  },
);
test.each([true, false])(
  'agency cover respects showRating=%s for an unrated company and omits unused panels',
  async (showRating) => {
    backend.mockImplementation(async (path) => {
      if (path === '/v1/regions') return Response.json({ items: regions });
      if (path.includes('/reviews?'))
        return Response.json({
          rating: null,
          reviewCount: 0,
          writtenReviewCount: 0,
          items: [],
        });
      if (path.includes('/team?'))
        return Response.json({ items: [], matched: 0, total: 0 });
      return Response.json({
        id: profile.id,
        name: 'Мой офис',
        kind: 'agency',
        showRating,
        regionCodes: [],
        about: '  ',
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
    expect(Boolean(screen.queryByText('Пока без оценок'))).toBe(showRating);
    expect(screen.queryByRole('link', { name: /^Рейтинг/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'О компании' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Регионы работы' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Мой офис', level: 1 }),
    ).toBeTruthy();
    expect(href('Команда (0)').hash).toBe('#agency-team');
  },
);
test('an agency review deep link opens the correct rating group without choosing a score', async () => {
  backend.mockImplementation(async (path) => {
    if (path === '/v1/regions') return Response.json({ items: regions });
    if (path.includes('/reviews?') || path.includes('/team?'))
      return Response.json({
        rating: null,
        reviewCount: 0,
        writtenReviewCount: 0,
        items: [],
        matched: 0,
        total: 0,
      });
    return Response.json({
      ...profile,
      listings: [],
      listingPageCount: 1,
      listingCountsByRegion: {},
    });
  });
  render(
    await ProfilePage({
      params: Promise.resolve({ id: profile.id }),
      searchParams: Promise.resolve({ review: '1' }),
    }),
  );
  const form = screen.getByRole('group', { name: 'Оцените агентство' });
  expect(within(form).getAllByRole('radio')).toHaveLength(5);
  expect(within(form).queryByRole('radio', { checked: true })).toBeNull();
  expect(
    screen.getByLabelText('Отзыв (необязательно)').hasAttribute('placeholder'),
  ).toBe(false);
  expect(screen.queryByText('Оцените агента')).toBeNull();
});
