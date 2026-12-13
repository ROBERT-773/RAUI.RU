import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Home from './page';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

vi.mock('../lib/server', () => ({
  site: 'https://raui.ru',
  publicProfessionals: async (_region: string | undefined, kind: string) => ({
    items: [],
    counts: { [kind]: 0 },
  }),
  publicRegions: async () => [],
  recentListings: async () => ({ items: [] }),
  publicRegistrationCount: async () => null,
}));

// The holiday banner has its own date-dependent coverage.
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-02-01T12:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('homepage exposes the public sections and live service destinations', async () => {
  render(await Home({ searchParams: Promise.resolve({}) }));
  expect(
    screen.getByRole('heading', {
      name: 'Найдите идеальную недвижимость',
      level: 1,
    }),
  ).toBeTruthy();
  const headings = screen.getAllByRole('heading', { level: 2 });
  const titles = headings.map((heading) => heading.textContent);
  expect(titles).toEqual([
    'Свежие объявления',
    'Бесплатное размещение объявлений',
    'Жилые комплексы от застройщиков',
    'Полезное о недвижимости',
    'Журнал РАУИ',
    'Специалисты по недвижимости',
    'Что обычно ищут',
    'Недвижимость по городам и регионам',
  ]);
  const recent = screen.getByRole('region', { name: 'Свежие объявления' });
  expect(
    within(recent).getByText('Станьте первым в этой подборке'),
  ).toBeTruthy();
  expect(
    within(recent)
      .getByRole('link', { name: 'Разместить объявление' })
      .getAttribute('href'),
  ).toBe('/account?action=publish');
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
