import type { Metadata } from 'next';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { site, searchCatalog } from '../lib/server';
import * as Registration from './consent/registration/page';
import * as Newsletter from './consent/newsletter/page';
import * as Privacy from './privacy/page';
import * as Terms from './terms/page';
import * as Rules from './support/placement-rules/page';
import * as Promotion from './support/promotion/page';
import * as Feed from './support/xml/page';
import * as Country from './(regional-catalog)/kupit-dom-dacha-zemelnye_uchastki/[[...segments]]/page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'public-test' }),
}));
vi.mock('../lib/server', () => ({
  site: 'https://raui.example',
  publicPromotionTariffs: async () => null,
  searchCatalog: vi.fn(),
}));
vi.mock('../components/search', () => ({ default: () => null }));
vi.mock('../lib/countryside', () => ({
  readCountryside: async (key: string) => ({
    key,
    title: 'Дома и участки',
    breadcrumbs: [],
    children: [],
  }),
  countrysideDefinition: () => ({}),
  countrysideHref: () => '/kupit-dom-dacha-zemelnye_uchastki',
}));
afterEach(cleanup);

function checkMetadata(
  meta: Metadata,
  container: HTMLElement,
  path: string,
  type: string,
) {
  const url = site + path;
  expect(meta.title).toEqual(expect.stringMatching(/\S/));
  expect(meta.description).toEqual(expect.stringMatching(/\S/));
  expect(meta.alternates?.canonical).toBe(url);
  expect(meta.openGraph).toMatchObject({
    title: meta.title,
    description: meta.description,
    url,
    images: [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
  });
  const scripts = container.querySelectorAll<HTMLScriptElement>(
    'script[type="application/ld+json"]',
  );
  expect(scripts).toHaveLength(1);
  expect(scripts[0]?.nonce).toBe('public-test');
  expect(JSON.parse(scripts[0]?.textContent || '{}')).toMatchObject({
    '@context': 'https://schema.org',
    '@type': type,
    '@id': url,
    name: meta.title,
    description: meta.description,
    url,
  });
}
test.each([
  ['/terms', Terms],
  ['/privacy', Privacy],
  ['/consent/registration', Registration],
  ['/consent/newsletter', Newsletter],
  ['/support/placement-rules', Rules],
  ['/support/promotion', Promotion],
  ['/support/xml', Feed],
] as const)(
  'publishes matching document metadata for %s',
  async (path, doc) => {
    const { container } = render(await doc.default());
    checkMetadata(doc.metadata, container, path, 'WebPage');
  },
);
test.each([true, false])(
  'keeps countryside preview with indexing %s',
  async (index) => {
    vi.mocked(searchCatalog).mockResolvedValue({
      items: index ? [{}] : [],
    } as Awaited<ReturnType<typeof searchCatalog>>);
    const props = { params: Promise.resolve({}) };
    const meta = await Country.generateMetadata(props);
    const { container } = render(await Country.default(props));
    checkMetadata(
      meta,
      container,
      '/kupit-dom-dacha-zemelnye_uchastki',
      'CollectionPage',
    );
    expect(meta.robots).toEqual({ index, follow: true });
  },
);
