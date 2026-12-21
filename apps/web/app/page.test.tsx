import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Home, { metadata } from './page';
import SearchPage from './search/page';

vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ 'x-nonce': 'homepage-test' }),
}));

const { searchCatalog } = vi.hoisted(() => ({
  searchCatalog: vi.fn().mockResolvedValue(null),
}));
vi.mock('../lib/server', () => ({
  site: 'https://raui.ru',
  publicProfessionals: async (_region: string | undefined, kind: string) => ({
    items: [],
    counts: { [kind]: 0 },
  }),
  publicRegions: async () => [],
  recentListings: async () => ({ items: [] }),
  searchCatalog,
  publicRegistrationCount: async () => null,
}));

// The holiday banner has its own date-dependent coverage.
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-02-01T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('the WebSite SearchAction reaches the visible query field and the listings API', async () => {
  const query = 'Москва, Арбат 7 & 8';
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url) =>
      Response.json(
        url.includes('/categories/')
          ? []
          : { items: [], total: 0, cursor: null, facets: {} },
      ),
  );
  vi.stubGlobal('fetch', fetch);
  const home = render(await Home({ searchParams: Promise.resolve({}) }));
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  const script = home.container.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"]',
  )!;
  expect(script.nonce).toBe('homepage-test');
  const graph = JSON.parse(script.textContent!)['@graph'];
  const website = graph.find(
    (entry: { '@type': string }) => entry['@type'] === 'WebSite',
  );
  expect(website.url).toBe('https://raui.ru/');
  expect(metadata.alternates?.canonical).toBe(website.url);
  expect(metadata.openGraph).toMatchObject({
    url: website.url,
    locale: 'ru_RU',
    siteName: 'РАУИ',
  });
  const action = website.potentialAction;
  expect(action).toMatchObject({
    '@type': 'SearchAction',
    target: {
      '@type': 'EntryPoint',
      urlTemplate: 'https://raui.ru/search?q={search_term_string}',
    },
    'query-input': 'required name=search_term_string',
  });
  const target = new URL(
    action.target.urlTemplate.replace(
      '{search_term_string}',
      encodeURIComponent(query),
    ),
  );
  home.unmount();
  render(
    await SearchPage({
      searchParams: Promise.resolve(Object.fromEntries(target.searchParams)),
    }),
  );
  expect(screen.getByLabelText('Поиск')).toHaveProperty('value', query);
  await waitFor(() => {
    const request = fetch.mock.calls.find(([url]) => url === '/api/v1/search');
    expect(request?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      q: query,
      limit: 20,
    });
  });
});

test('homepage exposes the public sections and live service destinations', async () => {
  render(await Home({ searchParams: Promise.resolve({}) }));
  expect(
    screen.getByRole('heading', {
      name: 'Купить или снять недвижимость',
      level: 1,
    }),
  ).toBeTruthy();
  const headings = screen.getAllByRole('heading', { level: 2 });
  const titles = headings.map((heading) => heading.textContent);
  expect(titles).toEqual([
    'Свежие объявления',
    'Как вам РАУИ?',
    'Жилые комплексы от застройщиков',
    'Полезное о недвижимости',
    'Журнал РАУИ',
    'Специалисты по недвижимости',
    'Что обычно ищут',
    'Недвижимость по городам и регионам',
  ]);
  const recent = screen.getByRole('region', { name: 'Свежие объявления' });
  expect(
    within(recent).getByText(
      'В выбранном регионе пока нет новых объявлений с фото.',
    ),
  ).toBeTruthy();
  expect(within(recent).getAllByRole('link')).toHaveLength(1);
  expect(
    within(recent)
      .getByRole('link', { name: 'Посмотреть все объявления' })
      .getAttribute('href'),
  ).toBe('/search?region=all');
  expect(
    within(screen.getByRole('search'))
      .getByRole('button', { name: 'Найти недвижимость' })
      .getAttribute('type'),
  ).toBe('submit');
  expect(
    screen.getAllByText('В этом регионе пока нет опубликованных профилей.'),
  ).toHaveLength(2);
  const services = screen.getByRole('region', {
    name: 'Полезное о недвижимости',
  });
  expect(within(services).getAllByRole('listitem')).toHaveLength(6);
  expect(
    within(services)
      .getByRole('link', { name: /Узнать цену квартиры/ })
      .getAttribute('href'),
  ).toBe('/services/apartment-prices');
});

test('SSR includes clean direct national links without regional photos and identifies the rental terms before calling', async () => {
  const id = '09afde52-2343-4323-badc-5da958f291e2';
  const listing = {
    id,
    title: 'Двухкомнатная квартира',
    locality: 'Долгопрудный',
    region_code: 'moscow_oblast',
    deal_type: 'long_rent',
    seller_type: 'owner',
    moveInAmount: 90000,
    availabilityConfirmedAt: '2026-12-20T12:00:00Z',
    price: 45000,
    category: 'apartment',
  };
  searchCatalog.mockResolvedValueOnce({
    items: [listing, listing, { ...listing, id: '../../bad' }],
  });
  const html = renderToStaticMarkup(
    await Home({ searchParams: Promise.resolve({}) }),
  );
  const phrase =
    'Знайте до звонка, сколько платить, кто сдаёт и свободен ли объект';
  expect(html).toContain(phrase);
  expect(metadata.description).toContain(phrase);
  expect(metadata.openGraph?.description).toBe(metadata.description);
  expect(searchCatalog).toHaveBeenLastCalledWith(
    { sort: 'newest', limit: 12 },
    false,
    expect.any(AbortSignal),
  );
  expect(html).toContain('href="/snyat-kvartiru/dolgoprudny"');
  expect(html).toContain('href="/kupit"');
  expect(html).toContain('href="/snyat"');
  expect(html.match(/href="\/listings\/[^"]+"/g)).toEqual([
    'href="/listings/' + id + '"',
  ]);
  expect(html.replace(/\s/g, ' ')).toContain('45 000 ₽ / мес.');
  expect(html).toContain('Двухкомнатная квартира');
  expect(html).toContain('href="/sitemap#listings"');
  expect(html).toContain('Собственник');
  expect(html).toContain('2026-12-20T12:00:00Z');
  expect(html.replace(/\s/g, ' ')).toContain('90 000 ₽');
});

test.each([null, { items: [] }, { items: [null] }, { items: 'invalid' }])(
  'SSR keeps the search and avoids empty national sections when the optional feed is %j',
  async (result) => {
    searchCatalog.mockResolvedValueOnce(result);
    const html = renderToStaticMarkup(
      await Home({ searchParams: Promise.resolve({}) }),
    );
    expect(html).toContain('action="/search"');
    expect(html).not.toContain('home-catalog-title');
    expect(html).toContain('href="/sitemap#listings"');
    expect(html).not.toContain('/snyat-kvartiru/dolgoprudny');
    expect(html).not.toContain('href="/listings/');
  },
);

test('national previews are bounded and each has a distinct direct link and a lazy cover', async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: String(i + 1).padStart(8, '0') + '-1234-4567-badc-000000000000',
    title: 'Квартира',
    locality: 'Химки',
    category: 'apartment',
    deal_type: 'sale',
    price: 8000000,
    media: [{ id: '11111111-1234-4567-badc-000000000000' }],
  }));
  searchCatalog.mockResolvedValueOnce({ items });
  const html = renderToStaticMarkup(
    await Home({ searchParams: Promise.resolve({}) }),
  );
  expect(html.match(/href="\/listings\/[^"]+"/g)).toEqual(
    items.slice(0, 6).map(({ id }) => 'href="/listings/' + id + '"'),
  );
  expect(html).toContain(
    '/api/v1/media/11111111-1234-4567-badc-000000000000/small',
  );
  expect(html).not.toContain('/snyat-kvartiru/dolgoprudny');
});

test('map and filters submit the same homepage search values', async () => {
  const { unmount } = render(await Home({ searchParams: Promise.resolve({}) }));
  try {
    const form = screen.getByRole<HTMLFormElement>('search', {
      name: 'Поиск недвижимости',
    });
    expect(form.getAttribute('action')).toBe('/search');
    fireEvent.click(within(form).getByRole('radio', { name: 'Снять' }));
    fireEvent.change(within(form).getByRole('combobox'), {
      target: { value: 'house' },
    });
    fireEvent.change(within(form).getByRole('searchbox'), {
      target: { value: 'Арбат' },
    });
    for (const [label, expected] of [
      ['Фильтры', { filters: '1' }],
      ['На карте', { mode: 'map' }],
      [/Поиск на карте/, { mode: 'map' }],
      [/Уведомления о новых объявлениях/, {}],
    ] as const) {
      const action = screen.getByRole<HTMLButtonElement>('button', {
        name: label,
      });
      expect(action.form).toBe(form);
      expect(Object.fromEntries(new FormData(form, action))).toEqual({
        region: 'moscow',
        deal: 'long_rent',
        category: 'house',
        q: 'Арбат',
        ...expected,
      });
    }
  } finally {
    unmount();
  }
});
