import { render, cleanup, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { site } from '../../lib/server';
import Page, { generateMetadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'hotels-test' }),
}));

test('Каталог отелей сохраняет адрес, превью ссылки и разметку', async () => {
  const metadata = await generateMetadata({
    searchParams: Promise.resolve({}),
  });
  const { container } = render(
    await Page({ searchParams: Promise.resolve({}) }),
  );
  const url = site + '/hotels';
  expect(metadata.title).toBeTruthy();
  expect(metadata.description).toContain('гостиницу');
  expect(metadata.alternates?.canonical).toBe(url);
  expect(metadata.openGraph).toMatchObject({
    type: 'website',
    title: metadata.title,
    description: metadata.description,
    url,
    locale: 'ru_RU',
    images: [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
  });
  const ld = container.querySelectorAll('script[type="application/ld+json"]');
  expect(ld).toHaveLength(1);
  expect(ld[0]?.getAttribute('nonce')).toBe('hotels-test');
  expect(JSON.parse(ld[0]?.textContent ?? '{}')).toMatchObject({
    '@type': 'CollectionPage',
    name: metadata.title,
    description: metadata.description,
    url,
  });
  expect(metadata.robots).toEqual({ index: true, follow: true });
  expect(screen.getByRole('combobox').getAttribute('placeholder')).toBe(
    'Например, Сочи',
  );
  expect(screen.getByRole('link', { name: 'Далее' }).getAttribute('href')).toBe(
    '/hotels?page=2',
  );
  const cards = container.querySelectorAll('li:has(h2)');
  expect(cards).toHaveLength(12);
  for (const card of cards) {
    const city = card.querySelector('span')?.textContent;
    expect(card.querySelector('p')?.textContent?.startsWith(city + ', ')).toBe(
      false,
    );
  }
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

test('Убирает только точный повтор города в начале адреса', async () => {
  const { container } = render(
    await Page({ searchParams: Promise.resolve({ q: 'Казань' }) }),
  );
  const text = Array.from(
    container.querySelectorAll('li:has(h2) p'),
    (node) => node.textContent,
  );
  expect(text).toContain('Односторонка Гривки, 1');
  expect(
    text.some((s) => s?.startsWith('Республика Татарстан, г. Казань,')),
  ).toBe(true);
});

test.each([{ q: 'Тестовый_поиск' }, { page: '2' }])(
  'фильтры и пагинация сохраняют канонический каталог',
  async (params) => {
    const searchParams = Promise.resolve(params);
    const meta = await generateMetadata({ searchParams });
    expect(meta.robots).toEqual({ index: false, follow: true });
    expect(meta.alternates?.canonical).toBe(site + '/hotels');
    expect(meta.openGraph?.url).toBe(site + '/hotels');
    const { container } = render(await Page({ searchParams }));
    expect(container.querySelectorAll('#hotel-results')).toHaveLength(1);
    expect(
      container.querySelector('#hotel-results')?.getAttribute('tabindex'),
    ).toBe('-1');
    expect(screen.getByRole('search').getAttribute('action')).toBe(
      '/hotels#hotel-results',
    );
    expect(
      container.querySelector('script[type="application/ld+json"]')
        ?.textContent,
    ).not.toContain('Тестовый_поиск');
    if ('q' in params)
      expect(
        screen
          .getByRole('link', { name: 'Сбросить поиск' })
          .getAttribute('href'),
      ).toBe('/hotels');
    else
      expect(
        screen.getByRole('link', { name: 'Назад' }).getAttribute('href'),
      ).toBe('/hotels');
  },
);
