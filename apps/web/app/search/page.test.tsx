import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { SearchDefinition } from '@raui/types/product';
import Page, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'search-test' }),
  cookies: async () => new Map(),
}));

test('search metadata uses the public URL and keeps private filters out of the preview', async () => {
  const { container, unmount } = render(
    await Page({ searchParams: Promise.resolve({ q: 'private-query' }) }),
  );
  const ld = container.querySelector('script[type="application/ld+json"]');
  expect(ld?.getAttribute('nonce')).toBe('search-test');
  expect(JSON.parse(ld!.textContent!)).toMatchObject({
    '@type': 'SearchResultsPage',
    url: metadata.alternates?.canonical,
  });
  expect(ld?.textContent).not.toContain('private-query');
  expect(metadata.openGraph?.url).toBe(metadata.alternates?.canonical);
  expect(metadata.openGraph?.images).toHaveLength(1);
  expect(metadata.robots).toEqual({ index: false, follow: true });
  unmount();
});

vi.mock('../../components/search', () => ({
  default: ({ initialDefinition }: { initialDefinition: SearchDefinition }) => (
    <output>{JSON.stringify(initialDefinition)}</output>
  ),
}));

test.each([
  [
    { deal: 'sale', region: 'tatarstan' },
    { dealType: 'sale', regionCode: 'tatarstan' },
  ],
  [
    { deal: 'long_rent', budget: '50000' },
    { dealType: 'long_rent', price: { max: 50000 } },
  ],
  [
    {
      deal: 'long_rent',
      budget: '60000',
      moveInMax: '150000',
      noCommission: '1',
      sellerType: 'owner',
    },
    {
      dealType: 'long_rent',
      price: { max: 60000 },
      moveInMax: 150000,
      noCommission: true,
      sellerType: 'owner',
    },
  ],
  [
    {
      deal: 'sale',
      moveInMax: '150000',
      noCommission: 'true',
      sellerType: 'owner',
    },
    { dealType: 'sale', sellerType: 'owner' },
  ],
  [
    { deal: 'long_rent', moveInMax: '1e5', noCommission: '0' },
    { dealType: 'long_rent' },
  ],
  [
    { deal: 'short_rent', city: 'moscow' },
    { dealType: 'short_rent', locality: 'Москва' },
  ],
  [
    {
      region: 'moscow_oblast',
      locality: ' Химки ',
      deal: 'long_rent',
      budget: '65000',
    },
    {
      regionCode: 'moscow_oblast',
      locality: 'Химки',
      dealType: 'long_rent',
      price: { max: 65000 },
    },
  ],
  [
    { region: 'tatarstan', locality: 'Казань', city: 'moscow' },
    { regionCode: 'tatarstan', locality: 'Казань' },
  ],
  [
    { region: 'tatarstan', locality: 'Казань', metro: 'Кремлёвская' },
    {
      regionCode: 'tatarstan',
      locality: 'Казань',
      attributes: { metro: 'Кремлёвская' },
    },
  ],
  [{ region: 'all' }, {}],
  [{ region: 'all', mode: 'map' }, {}],
  [{ region: 'all', city: 'moscow', locality: 'Москва' }, {}],
  [{ region: 'all', metro: 'Арбатская' }, {}],
  [{ region: 'all', metro: ['Арбатская', 'Фили'] }, {}],
  [{ mode: 'map' }, { regionCode: 'moscow' }],
  [
    {
      mode: 'map',
      definition: JSON.stringify({ limit: 20, dealType: 'sale' }),
    },
    { dealType: 'sale' },
  ],
  [
    {
      definition: JSON.stringify({
        limit: 20,
        regionCode: 'moscow_oblast',
        locality: 'Химки',
        district: 'Левобережный',
      }),
    },
    {
      regionCode: 'moscow_oblast',
      locality: 'Химки',
      district: 'Левобережный',
    },
  ],
  [
    { region: 'moscow_oblast', locality: 'а'.repeat(151) },
    { regionCode: 'moscow_oblast' },
  ],
  [
    { region: 'moscow_oblast', locality: 'Химки\nулица' },
    { regionCode: 'moscow_oblast' },
  ],
  [
    { deal: 'sale', region: 'tatarstan', q: ' Казань ' },
    { dealType: 'sale', regionCode: 'tatarstan', q: 'Казань' },
  ],
  [
    { deal: 'long_rent', region: 'moscow', category: 'house' },
    { dealType: 'long_rent', regionCode: 'moscow', category: 'house' },
  ],
  [
    { deal: 'long_rent', category: 'room', longRentDuration: 'year_or_longer' },
    {
      dealType: 'long_rent',
      category: 'room',
      longRentDuration: 'year_or_longer',
    },
  ],
  [
    { deal: 'long_rent', longRentDuration: 'several_months' },
    { dealType: 'long_rent', longRentDuration: 'several_months' },
  ],
  [
    {
      deal: 'short_rent',
      category: 'room',
      longRentDuration: 'year_or_longer',
    },
    { dealType: 'short_rent', category: 'room' },
  ],
  [
    { deal: 'sale', categoryGroup: 'apartments_for_sale' },
    { dealType: 'sale', categoryGroup: 'apartments_for_sale' },
  ],
  [
    { deal: 'long_rent', categoryGroup: 'apartments_for_sale' },
    { dealType: 'long_rent' },
  ],
  [
    {
      deal: 'sale',
      categoryGroup: 'apartments_for_sale',
      category: 'new_build',
    },
    { dealType: 'sale', category: 'new_build' },
  ],
  [
    {
      category: 'house',
      definition: JSON.stringify({
        limit: 20,
        category: 'room',
        dealType: 'short_rent',
      }),
    },
    { category: 'room', dealType: 'short_rent' },
  ],
  [{ category: 'unknown' }, {}],
  [{ deal: 'unknown' }, {}],
])(
  'keeps the geographic scope explicitly supplied by the search link %j',
  async (params, expected) => {
    const { unmount } = render(
      await Page({ searchParams: Promise.resolve(params) }),
    );
    try {
      expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toEqual({
        limit: 20,
        ...expected,
      });
    } finally {
      unmount();
    }
  },
);

test.each([
  [
    { region: 'moscow_oblast', locality: 'Химки' },
    { regionCode: 'moscow_oblast', locality: 'Химки' },
  ],
  [{ region: 'tatarstan', mode: 'map' }, { regionCode: 'tatarstan' }],
  [{ region: 'all' }, {}],
  [{ region: 'all', mode: 'map' }, {}],
] as const)(
  'explicit geography overrides an older encoded search on reload %j',
  async (params, geography) => {
    const filters: SearchDefinition = {
      dealType: 'long_rent',
      category: 'apartment',
      longRentDuration: 'year_or_longer',
      price: { max: 75000 },
      q: 'с мебелью',
      attributes: { rooms: { min: 2 } },
      sort: 'newest',
      limit: 25,
    };
    const definition = JSON.stringify({
      ...filters,
      regionCode: 'moscow',
      locality: 'Москва',
      district: 'Арбат',
      attributes: { ...filters.attributes, metro: 'Арбатская' },
      bounds: [37, 55, 38, 56],
      cursor: 'previous-results',
    });
    const { unmount } = render(
      await Page({ searchParams: Promise.resolve({ definition, ...params }) }),
    );
    try {
      expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual({
        ...filters,
        ...geography,
      });
    } finally {
      unmount();
    }
  },
);
