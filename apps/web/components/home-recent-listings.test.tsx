import type { ListingCard } from '@raui/types/product';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import HomeRecentListings from './home-recent-listings';

const listing = {
  id: 'flat-17',
  title: 'Квартира у парка',
  price: 9_999_999,
  price_per_m2: null,
  deal_type: 'sale',
  category: 'apartment',
  address: 'Москва, Лесная улица, 17',
  locality: 'Москва',
  district: 'Тверской',
  longitude: 37.59,
  latitude: 55.77,
  attributes: { area: 50, rooms: 2 },
  seller_type: 'owner',
  media: [{ id: 'listing-photo', url: '/v1/media/listing-photo/small' }],
} satisfies ListingCard;

afterEach(cleanup);

test('the showcase uses the same section heading and presents the original listing and seller', () => {
  render(
    <HomeRecentListings
      initialRegion="moscow"
      initialListings={{
        showcase: [listing],
        items: [{ ...listing, id: 'flat-18', summary: listing.title }],
      }}
    />,
  );

  const showcase = screen.getByRole('region', { name: 'Витрина объявлений' });
  const fresh = screen.getByRole('region', { name: 'Свежие объявления' });
  const showcaseHeading = within(showcase).getByRole('heading', { level: 2 });
  const freshHeading = within(fresh).getByRole('heading', { level: 2 });
  expect(showcaseHeading.parentElement?.className).toBe(
    freshHeading.parentElement?.className,
  );
  expect(
    within(showcase).queryByText('Продвижение', { exact: true }),
  ).toBeNull();
  expect(
    within(showcase).getByText('Собственник', { exact: true }),
  ).toBeTruthy();
  const link = within(showcase).getByRole('link', { name: /Квартира у парка/ });
  expect(link.getAttribute('href')).toBe('/listings/flat-17');
  expect(link.querySelector('img')?.src).toMatch(
    /\/api\/v1\/media\/listing-photo\/small$/,
  );
  expect(link.querySelector('img')?.getAttribute('loading')).toBe('eager');
});

test('an empty showcase creates no placeholder cards next to fresh listings', () => {
  render(
    <HomeRecentListings
      initialRegion="moscow"
      initialListings={{ showcase: [], items: [] }}
    />,
  );

  expect(
    screen.queryByRole('region', { name: 'Витрина объявлений' }),
  ).toBeNull();
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getByText('Станьте первым в этой подборке')).toBeTruthy();
});
