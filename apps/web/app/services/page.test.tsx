import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { site } from '../../lib/server';
import Page, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'services-test' }),
}));

test('Страница сервисов сохраняет адрес, превью ссылки и разметку', async () => {
  const { container } = render(await Page());
  const url = site + '/services';
  expect(metadata.title).toBeTruthy();
  expect(metadata.description).toContain('карт');
  expect(metadata.description).not.toMatch(/(?:^|\s)(?:отел[ьяеи]|гостиниц)/i);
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
  expect(ld[0]?.getAttribute('nonce')).toBe('services-test');
  expect(JSON.parse(ld[0]?.textContent ?? '{}')).toMatchObject({
    '@type': 'CollectionPage',
    name: metadata.title,
    description: metadata.description,
    url,
  });
  const links = Array.from(container.querySelectorAll('main section a'), (a) =>
    a.getAttribute('href'),
  );
  expect(links).toEqual([
    '/articles/sdelka',
    '/account/listings',
    '/search?mode=map',
    '/services/apartment-prices',
    '/account',
    '/',
  ]);
  expect(container.querySelector('#deals')).toBeTruthy();
  expect(container.querySelector('#mobile')).toBeTruthy();
});
