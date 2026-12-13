import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ListingCard, SearchPage } from '@raui/types/product';
import SimilarListings from './similar-listings';
import { searchCatalog } from '../../../lib/server';

vi.mock('../../../lib/server', () => ({ searchCatalog: vi.fn() }));
afterEach(cleanup);
const filters = {
  locality: 'Казань',
  regionCode: 'tatarstan',
  category: 'apartment',
  dealType: 'sale',
} as const;
function page(ids: string[]): SearchPage {
  const items: ListingCard[] = ids.map((id) => ({
    id,
    title: 'Объект ' + id,
    address: 'Казань',
    price: 10000000,
    category: filters.category,
    deal_type: filters.dealType,
    attributes: {},
    media: [],
    price_per_m2: null,
    locality: filters.locality,
    district: '',
    longitude: 49,
    latitude: 55,
  }));
  return {
    items,
    total: items.length,
    totalIsEstimate: false,
    cursor: null,
    facets: {},
  };
}
test('matches the published catalog by area, type and deal while excluding the current listing', async () => {
  vi.mocked(searchCatalog).mockResolvedValue(
    page(['self', 'second', 'third', 'fourth']),
  );
  render(await SimilarListings({ id: 'self', filters }));
  expect(searchCatalog).toHaveBeenCalledWith({ ...filters, limit: 4 });
  expect(screen.queryByRole('link', { name: 'Объект self' })).toBeNull();
  expect(
    screen.getAllByRole('link').map((item) => item.getAttribute('href')),
  ).toEqual(['/listings/second', '/listings/third', '/listings/fourth']);
});
test('omits unavailable results and a catalog containing only the current listing', async () => {
  for (const result of [null, page(['self'])]) {
    vi.mocked(searchCatalog).mockResolvedValue(result);
    expect(await SimilarListings({ id: 'self', filters })).toBeNull();
  }
});
