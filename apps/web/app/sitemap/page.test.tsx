import { render, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { site } from '../../lib/server';
import SitemapPage, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'sitemap-test' }),
}));

test('карта сайта сохраняет разделы, уникальные ссылки и публичную разметку', async () => {
  const { getByRole, container } = render(await SitemapPage());
  const sections = within(getByRole('navigation', { name: 'Разделы РАУИ' }));
  expect(sections.getAllByRole('heading', { level: 2 })).toHaveLength(5);
  const links = sections
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));
  expect(links).toHaveLength(19);
  expect(new Set(links).size).toBe(links.length);
  expect(links).toEqual(
    expect.arrayContaining([
      '/search',
      '/support',
      '/professionals?kind=agent',
      '/professionals?kind=agency',
    ]),
  );
  expect(getByRole('link', { name: /XML-карта/ }).getAttribute('href')).toBe(
    '/sitemap.xml',
  );

  const url = site + '/sitemap';
  expect(metadata.alternates?.canonical).toBe(url);
  expect(metadata.openGraph).toMatchObject({
    title: metadata.title,
    description: metadata.description,
    url,
  });
  const ld = container.querySelector('script[type="application/ld+json"]');
  expect(ld?.getAttribute('nonce')).toBe('sitemap-test');
  expect(JSON.parse(ld?.textContent ?? '{}')).toMatchObject({
    '@type': 'CollectionPage',
    name: metadata.title,
    url,
  });
});
