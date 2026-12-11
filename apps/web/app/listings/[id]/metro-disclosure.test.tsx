import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  detail,
  publicListingManagement,
  type Detail,
} from '../../../lib/server';
import Page from './page';

vi.mock('../../../lib/server', () => ({
  detail: vi.fn(),
  publicListingManagement: vi.fn(async () => null),
  site: 'https://raui.example',
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('./similar-listings', () => ({ default: () => null }));

afterEach(cleanup);

async function openListing(
  attributes: Detail['property']['attributes'],
  management: Awaited<ReturnType<typeof publicListingManagement>> = null,
) {
  const id = '00000000-0000-4000-8000-000000000001';
  vi.mocked(publicListingManagement).mockResolvedValue(management);
  vi.mocked(detail).mockResolvedValue({
    id,
    title: 'Квартира',
    price: '1000',
    description: 'Описание',
    dealType: 'sale',
    property: {
      category_code: 'apartment',
      attributes,
      formatted: 'Москва, Тверская улица, 19',
      locality: 'Москва',
      longitude: 37.604,
      latitude: 55.765,
    },
    media: [],
  });
  return render(
    await Page({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve({}),
    }),
  );
}

test('the owner can reach the edit link before three inferred stations', async () => {
  await openListing({}, 'owner');

  const edit = screen.getByRole('link', { name: 'Редактировать объявление' });
  const stations = screen.getAllByText(/^Метро /);
  expect(stations).toHaveLength(3);
  for (const station of stations) {
    expect(
      edit.compareDocumentPosition(station) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});

test('three saved stations remain visible and the fourth can be opened and closed', async () => {
  await openListing({
    metro: 'Тверская',
    metro_walk_minutes: 3,
    additional_metro: 'Пушкинская',
    additional_metro_transit_minutes: 4,
    metro_3: 'Чеховская',
    metro_3_walk_minutes: 7,
    metro_4: 'Маяковская',
    metro_4_walk_minutes: 13,
    metro_4_transit_minutes: 6,
  });

  const expand = screen.getByText('Ещё 1 станция');
  const disclosure = expand.closest('details');
  expect(disclosure?.open).toBe(false);
  for (const row of [
    'Метро Тверская · 3 мин пешком',
    'Метро Пушкинская · 4 мин на транспорте',
    'Метро Чеховская · 7 мин пешком',
  ]) {
    expect(screen.getByText(row).closest('details')).toBeNull();
  }
  expect(disclosure).not.toBeNull();
  const extra = within(disclosure!).getByText(
    'Метро Маяковская · 13 мин пешком · 6 мин на транспорте',
  );
  expect(extra.closest('details')).toBe(disclosure);
  const summary = expand.closest('summary')!;
  fireEvent.click(summary);
  expect(disclosure!.open).toBe(true);
  fireEvent.click(summary);
  expect(disclosure!.open).toBe(false);
});

test('legacy stations keep their authored name and missing or stale route times stay hidden', async () => {
  await openListing({
    metro: '  Тверская ',
    metro_walk_minutes: '3',
    metro_transit_minutes: 0,
    additional_metro: 'ТВЕРСКАЯ',
    additional_metro_walk_minutes: 4,
    metro_3_walk_minutes: 29,
    metro_4: 'Чеховская',
    metro_4_walk_minutes: 2.5,
    metro_4_transit_minutes: true,
  });

  expect(screen.getAllByText(/метро тверская/i)).toHaveLength(1);
  expect(screen.getByText('Метро Тверская · 3 мин пешком')).toBeTruthy();
  expect(screen.getByText('Метро Чеховская')).toBeTruthy();
  expect(screen.queryByText('Ещё 1 станция')).toBeNull();
  for (const value of ['29', '2.5', '4 мин пешком', '1 мин на транспорте'])
    expect(screen.queryByText(value, { exact: false })).toBeNull();
});
