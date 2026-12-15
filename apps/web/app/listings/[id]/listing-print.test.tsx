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
  publicListingManagement: vi.fn(),
  site: 'https://raui.example',
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('./similar-listings', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const listing: Detail = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Квартира рядом с парком',
  price: '15000',
  dealType: 'long_rent',
  description:
    'Кухня выходит на тихий двор. '.repeat(20) +
    'Окна в спальне выходят на парк.',
  property: {
    category_code: 'apartment',
    attributes: {
      rooms: 2,
      area: 55,
      floor: 3,
      living_area: 40,
      kitchen_area: 7,
      ceiling_height: 2.8,
      building_year: 2005,
      accessible_elevator_90cm: true,
    },
    formatted: 'Москва, Тестовая улица, 4',
    locality: '',
    latitude: 0,
    longitude: 0,
  },
  media: [
    {
      id: 'cover',
      kind: 'photo',
      variants: { large: { url: '/cover', width: 800, height: 600 } },
    },
    {
      id: 'gallery-photo',
      kind: 'photo',
      variants: { large: { url: '/other', width: 800, height: 600 } },
    },
  ],
};

async function show(
  management: Awaited<ReturnType<typeof publicListingManagement>>,
  data = listing,
) {
  vi.mocked(detail).mockResolvedValue(data);
  vi.mocked(publicListingManagement).mockResolvedValue(management);
  return render(
    await Page({
      params: Promise.resolve({ id: data.id }),
      searchParams: Promise.resolve({ photo: 'gallery-photo' }),
    }),
  );
}

test.each(['owner', 'manager'] as const)(
  'an authorized %s can open the system print window for the complete object sheet',
  async (management) => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { container } = await show(management);
    const action = screen.getByRole('button', { name: 'Печать' });
    expect(
      within(action.parentElement!).getByRole('link', {
        name: 'Редактировать фото',
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('article', { name: 'Объявление для печати' }),
    ).toBeNull();
    const article = container.querySelector<HTMLElement>(
      '[aria-label="Объявление для печати"]',
    )!;
    expect(article.hidden).toBe(true);
    const sheet = within(article);
    expect(sheet.getByText(listing.title)).toBeTruthy();
    expect(sheet.getByText(listing.property.formatted)).toBeTruthy();
    expect(sheet.getByText(/15\s000.*мес/)).toBeTruthy();
    expect(sheet.getByText('Номер объявления ' + listing.id)).toBeTruthy();
    expect(sheet.getByText(/Окна в спальне выходят на парк\.$/)).toBeTruthy();
    expect(sheet.getByText('2.8')).toBeTruthy();
    expect(sheet.getByText('2005')).toBeTruthy();
    expect(sheet.getByText('Лифт с проёмом от 90 см')).toBeTruthy();
    expect(article.querySelector('img')?.getAttribute('src')).toBe(
      '/api/v1/media/cover/large',
    );
    expect(article.querySelectorAll('img')).toHaveLength(1);
    expect(article.querySelector('button, details, a, nav')).toBeNull();
    fireEvent.click(action);
    expect(print).toHaveBeenCalledTimes(1);
  },
);

test('public apartment details display the vacancy date and never the broker bonus', async () => {
  const rentalTerms = {
    vacantFrom: '2028-02-29',
    rentalPartnerBonusPercent: 37.25,
    commission: 50,
    commissionPayer: 'tenant',
  } as const;
  const { container } = await show(null, { ...listing, rentalTerms });
  expect(container.textContent).toContain('29.02.2028');
  expect(container.innerHTML).not.toMatch(
    /rentalPartnerBonusPercent|37[.,]25|бонус посреднику/i,
  );
});

test('a guest has no management print action or dedicated print markup', async () => {
  const { container } = await show(null);
  expect(screen.queryByRole('button', { name: 'Печать' })).toBeNull();
  expect(
    container.querySelector('[aria-label="Объявление для печати"]'),
  ).toBeNull();
});

test('the owner can print a listing without published photos', async () => {
  const { container } = await show('owner', { ...listing, media: [] });
  expect(screen.getByRole('button', { name: 'Печать' })).toBeTruthy();
  const article = container.querySelector(
    '[aria-label="Объявление для печати"]',
  )!;
  expect(article.querySelector('img')).toBeNull();
  expect(within(article as HTMLElement).getByText(listing.title)).toBeTruthy();
});
