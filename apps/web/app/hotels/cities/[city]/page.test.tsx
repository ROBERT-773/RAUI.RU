import { render, cleanup, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { site } from '../../../../lib/server';
import { hotelCities } from '../../../../lib/hotels';
import City, { generateMetadata } from './page';
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'test-city' }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => {
    throw new Error('not found');
  },
}));
afterEach(cleanup);
const props = (city: string, query: { q?: string; page?: string } = {}) => ({
  params: Promise.resolve({ city }),
  searchParams: Promise.resolve(query),
});
test('все направления ведут на собственный адрес с названием и изображением', async () => {
  expect(hotelCities.length).toBeGreaterThan(0);
  for (const city of hotelCities) {
    const metadata = await generateMetadata(props(city.slug));
    const url = site + '/hotels/cities/' + city.slug;
    expect(metadata.title).toContain(city.name);
    expect(metadata.description).toContain(city.name);
    expect(metadata.alternates?.canonical).toBe(url);
    expect(metadata.openGraph).toMatchObject({
      title: metadata.title,
      description: metadata.description,
      url,
      locale: 'ru_RU',
      type: 'website',
      images: [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  }
});
test.each([{ q: 'НичегоНеНайдено' }, { page: '2' }])(
  'поиск и пагинация сохраняют направление %o',
  async (query) => {
    const input = props('kazan', query),
      metadata = await generateMetadata(input);
    const { container } = render(await City(input));
    const path = '/hotels/cities/kazan';
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.openGraph?.url).toBe(site + path);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Отели · Казань',
    );
    expect(
      screen
        .getByRole('link', { name: 'Все направления' })
        .getAttribute('href'),
    ).toBe('/hotels');
    expect(screen.getByRole('search').getAttribute('action')).toBe(
      path + '#hotel-results',
    );
    expect(
      screen.getByRole('combobox', { name: 'Отель или адрес' }),
    ).toBeTruthy();
    const ld = container.querySelectorAll('script[type="application/ld+json"]');
    expect(ld).toHaveLength(1);
    expect(ld[0]?.getAttribute('nonce')).toBe('test-city');
    expect(JSON.parse(ld[0]?.textContent ?? '{}')).toMatchObject({
      '@type': 'CollectionPage',
      url: site + path,
      name: metadata.title,
      description: metadata.description,
    });
    if ('q' in query)
      expect(
        screen
          .getByRole('link', { name: 'Сбросить поиск' })
          .getAttribute('href'),
      ).toBe(path);
  },
);
test('нет страницы для неизвестного города', async () => {
  const input = props('unknown-city');
  await expect(generateMetadata(input)).rejects.toThrow('not found');
  await expect(City(input)).rejects.toThrow('not found');
});
