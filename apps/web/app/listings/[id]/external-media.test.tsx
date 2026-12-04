import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import Page from './page';
import { detail, type Detail } from '../../../lib/server';

vi.mock('../../../lib/server', () => ({
  detail: vi.fn(),
  publicListingManagement: vi.fn(async () => null),
  site: 'https://raui.example',
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('../../../components/detail-actions', () => ({
  default: () => null,
  ListingCollectionActions: () => null,
}));
vi.mock('../../../components/listing-location-map', () => ({
  ListingLocationPanel: () => null,
}));
vi.mock('./similar-listings', () => ({ default: () => null }));
afterEach(cleanup);
test('the public listing puts saved video before photos and omits unsafe destinations', async () => {
  const data: Detail = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Объект',
    price: '1000',
    description: 'Описание объекта',
    dealType: 'sale',
    property: {
      category_code: 'apartment',
      attributes: {},
      formatted: 'Адрес',
      locality: '',
      longitude: 0,
      latitude: 0,
    },
    media: [
      {
        id: 'existing-photo',
        kind: 'photo',
        variants: { large: { url: '/photo', width: 800, height: 600 } },
      },
    ],
    externalMedia: {
      videoUrl: 'https://video.example/flat',
      virtualTourUrl: 'http://tour.example/flat',
    },
  };
  vi.mocked(detail).mockResolvedValue(data);
  render(
    await Page({
      params: Promise.resolve({ id: data.id }),
      searchParams: Promise.resolve({}),
    }),
  );
  const nav = screen.getByRole('navigation', { name: 'Видео и 3D-тур' });
  const photos = screen.getByRole('region', { name: 'Фотографии' });
  expect(
    nav.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const link = within(nav).getByRole('link', { name: /Смотреть видео/ });
  expect(link.getAttribute('href')).toBe(data.externalMedia?.videoUrl);
  expect(within(nav).queryByRole('link', { name: /3D-тур/ })).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
});
