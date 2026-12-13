import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import RecentlyViewedListings from './recently-viewed-listings';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

test('shows only still-public listings in the order they were last viewed', async () => {
  const ids = [
    '675683f0-70c2-4569-92fc-73a03fb32957',
    '5547dcef-1c04-41a1-92e2-459b1945070e',
    '301cfd5a-9aa4-402e-a03d-3e8966a38707',
    'eae289ec-a03c-4033-b5f1-d7aa2fe937e5',
  ] as const;
  localStorage.setItem('raui:recent-listings', JSON.stringify(ids));
  const card = (id: string, title: string) => ({
    id,
    title,
    price: 100,
    deal_type: 'sale',
    address: 'Москва',
    attributes: {},
    media: [],
  });
  vi.mocked(api).mockResolvedValue({
    items: [card(ids[1]!, 'Второе'), card(ids[0]!, 'Первое')],
  });
  render(<RecentlyViewedListings listingId={ids[3]} />);

  const section = await screen.findByRole('region', {
    name: 'Недавно вы смотрели',
  });
  expect(
    within(section)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
  ).toEqual(['/listings/' + ids[0], '/listings/' + ids[1]]);
  expect(api).toHaveBeenCalledWith('v1/search/selection', 'POST', {
    ids: ids.slice(0, 3),
    definition: {},
  });
  expect(JSON.parse(localStorage.getItem('raui:recent-listings')!)).toEqual([
    ids[3],
    ...ids.slice(0, 3),
  ]);
});
