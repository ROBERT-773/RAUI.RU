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
  category = 'apartment',
  deal: Detail['dealType'] = 'sale',
) {
  const id = '00000000-0000-4000-8000-000000000001';
  vi.mocked(publicListingManagement).mockResolvedValue(management);
  vi.mocked(detail).mockResolvedValue({
    id,
    title: 'Квартира',
    price: '1000',
    description: 'Описание',
    dealType: deal,
    property: {
      category_code: category,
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

test('a public office hides old dwelling and warehouse fields while retaining ordinary facts', async () => {
  await openListing(
    {
      commercial_property_type: 'Офис',
      area: 120,
      floor: 3,
      building_year: 2005,
      furniture: false,
      rent_commission: 15,
      rooms: 2,
      living_area: 40,
      bathroom: 'Раздельный',
      balcony_count: 2,
      country_house_material: 'wood',
      automatic_gates: true,
      room_details: '[{"area":18}]',
      mortgage: false,
    },
    null,
    'commercial',
    'long_rent',
  );
  for (const [label, value] of [
    ['Площадь, м²', '120'],
    ['Этаж', '3'],
    ['Год постройки', '2005'],
    ['Мебель', 'Нет'],
    ['Комиссия, %', '15'],
  ])
    expect(screen.getByText(label!).nextElementSibling?.textContent).toBe(
      value,
    );
  for (const label of [
    'Комнаты',
    'Жилая площадь, м²',
    'Санузел',
    'Балконы, шт.',
    'Материал дома',
    'Автоматические ворота',
    'Площади и планировка комнат',
    'Ипотека',
  ])
    expect(screen.queryByText(label)).toBeNull();
});

test.each(['land', 'commercial'])(
  'a public %s land listing shows the lot area and utilities without building facts',
  async (category) => {
    await openListing(
      {
        ...(category === 'commercial' && {
          commercial_property_type: 'Коммерческая земля',
        }),
        area: 750,
        electricity: false,
        floor: 2,
        building_year: 2005,
        heating: true,
        rooms: 3,
      },
      null,
      category,
    );
    expect(
      screen.getByText('Площадь участка, м²').nextElementSibling?.textContent,
    ).toBe('750 (7,5 сот.)');
    expect(
      screen.getByText('Электричество').nextElementSibling?.textContent,
    ).toBe('Нет');
    for (const label of [
      'О здании',
      'Год постройки',
      'Этаж',
      'Комнаты',
      'Отопление',
    ])
      expect(screen.queryByText(label)).toBeNull();
  },
);

test('a parking card retains an explicit negative and building level while omitting unknown and dwelling data', async () => {
  await openListing(
    {
      area: 15,
      floor: -1,
      parking_unit_type: 'parking_space',
      fire_suppression: false,
      water_supply: null,
      rooms: 2,
      intercom: true,
    },
    null,
    'parking',
  );
  expect(screen.getByText('Тип объекта').nextElementSibling?.textContent).toBe(
    'Машино-место',
  );
  expect(screen.getByText('Этаж').nextElementSibling?.textContent).toBe('-1');
  expect(
    screen.getByText('Пожаротушение').nextElementSibling?.textContent,
  ).toBe('Нет');
  for (const label of ['Водоснабжение', 'Комнаты', 'Домофон'])
    expect(screen.queryByText(label)).toBeNull();
});

test('a room sale shows explicit room and total areas while omitting a historical rental count', async () => {
  await openListing(
    { area: 48, room_area: 16.5, rooms_in_apartment: 3, rooms_for_rent: 1 },
    null,
    'room',
  );
  expect(
    screen.getByText('Общая площадь, м²').nextElementSibling?.textContent,
  ).toBe('48');
  expect(
    screen.getByText('Площадь комнаты, м²').nextElementSibling?.textContent,
  ).toBe('16.5');
  expect(
    screen.getByText('Комнат в квартире').nextElementSibling?.textContent,
  ).toBe('3');
  expect(screen.queryByText('Комнат в аренду')).toBeNull();
});

test('the owner can reach the edit link before three inferred stations', async () => {
  await openListing({}, 'owner');

  const edit = screen.getByRole('link', { name: 'Редактировать объявление' });
  const stations = screen
    .getByRole('group', { name: 'Метро и МЦД' })
    .querySelectorAll('p');
  expect(stations).toHaveLength(3);
  for (const station of stations) {
    expect(
      edit.compareDocumentPosition(station) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});

test.each(['owner', 'manager'] as const)(
  'an authorized %s can open the same listing directly in the photo section',
  async (management) => {
    await openListing({}, management);
    const edit = screen.getByRole('link', { name: 'Редактировать объявление' });
    const photos = screen.getByRole('link', { name: 'Редактировать фото' });
    const target = new URL(edit.getAttribute('href')!, window.location.href);
    expect(target.origin).toBe(window.location.origin);
    expect(target.pathname).toBe('/account/listings');
    expect(target.searchParams.get('listing')).toBe(
      '00000000-0000-4000-8000-000000000001',
    );
    expect(target.searchParams.get('edit')).toBe('1');
    expect(target.hash).toBe('#listing-editor');
    target.searchParams.set('section', 'photos');
    expect(
      new URL(photos.getAttribute('href')!, window.location.href).href,
    ).toBe(target.href);
  },
);

test('a guest or another author without management access sees neither editor link', async () => {
  await openListing({});
  expect(screen.queryByRole('link', { name: 'Редактировать фото' })).toBeNull();
  expect(
    screen.queryByRole('link', { name: 'Редактировать объявление' }),
  ).toBeNull();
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
  for (const [name, time] of [
    ['Тверская', '3 мин пешком'],
    ['Пушкинская', '4 мин на транспорте'],
    ['Чеховская', '7 мин пешком'],
  ] as const) {
    const station = screen.getByText(name);
    expect(station.closest('details')).toBeNull();
    expect(within(station.closest('p')!).getByText(time)).toBeTruthy();
  }
  expect(disclosure).not.toBeNull();
  const otherStation = within(disclosure!).getByText('Маяковская');
  expect(
    within(otherStation.closest('p')!).getByText(
      '13 мин пешком · 6 мин на транспорте',
    ),
  ).toBeTruthy();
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

  expect(screen.getAllByText(/^тверская$/i)).toHaveLength(1);
  expect(
    within(screen.getByText('Тверская').closest('p')!).getByText(
      '3 мин пешком',
    ),
  ).toBeTruthy();
  expect(screen.getByText('Чеховская')).toBeTruthy();
  expect(screen.queryByText(/^Метро /)).toBeNull();
  expect(screen.queryByText('Ещё 1 станция')).toBeNull();
  for (const value of ['29', '2.5', '4 мин пешком', '1 мин на транспорте'])
    expect(screen.queryByText(value, { exact: false })).toBeNull();
});

test('confirmed MCD line numbers are visible next to the station, and unknown lines stay neutral', async () => {
  await openListing({
    metro: 'Лобня',
    metro_walk_minutes: 8,
    additional_metro: 'Станция Северная',
  });
  const transport = within(screen.getByRole('group', { name: 'Метро и МЦД' }));
  const lobnya = within(transport.getByText('Лобня').closest('p')!);
  expect(lobnya.getByText('МЦД-1').hasAttribute('aria-hidden')).toBe(false);
  expect(
    lobnya.getByText('М').style.getPropertyValue('--metro-line-color'),
  ).toBe('#F5A528');
  expect(lobnya.getByText('8 мин пешком')).toBeTruthy();
  const unknown = within(transport.getByText('Станция Северная').closest('p')!);
  expect(
    unknown.getByText('М').style.getPropertyValue('--metro-line-color'),
  ).toBe('');
  expect(unknown.queryByText(/МЦД-/)).toBeNull();
});
