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
    { deal: 'short_rent', city: 'moscow' },
    { dealType: 'short_rent', locality: 'Москва' },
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
