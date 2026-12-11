// @vitest-environment node
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import RegionalCatalogPage, { catalogMetadata } from './region-catalog-page';
import { dolgoprudnyCatalogDefinition } from '../lib/region-catalog';

const { searchCatalog } = vi.hoisted(() => ({ searchCatalog: vi.fn() }));
vi.mock('../lib/server', () => ({ site: 'https://raui.ru', searchCatalog }));
vi.mock('./search', () => ({
  default: function Search({
    title,
    children,
  }: {
    title: string;
    children: ReactNode;
  }) {
    return (
      <>
        <h1>{title}</h1>
        {children}
      </>
    );
  },
}));

describe('Dolgoprudny apartments for sale', () => {
  beforeEach(() => {
    searchCatalog.mockReset();
  });

  test('uses the exact city search and conditionally allows indexing', async () => {
    searchCatalog.mockResolvedValueOnce({ items: [{}] });
    const meta = await catalogMetadata('dolgoprudny', 'sale');
    expect(searchCatalog).toHaveBeenLastCalledWith(
      dolgoprudnyCatalogDefinition(),
    );
    expect(meta).toMatchObject({
      title: 'Купить квартиру в Долгопрудном',
      alternates: { canonical: 'https://raui.ru/kupit-kvartiru/dolgoprudny' },
      robots: { index: true, follow: true },
    });

    searchCatalog.mockResolvedValueOnce({ items: [] });
    const empty = await catalogMetadata('dolgoprudny', 'sale');
    expect(empty.robots).toEqual({ index: false, follow: true });
  });

  test('links the city and region purchase catalogs in both directions', async () => {
    searchCatalog.mockResolvedValue({ items: [] });
    const regionalMarkup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug: 'moskovskaya-oblast', intent: 'sale' }),
    );
    expect(regionalMarkup).toContain('href="/kupit-kvartiru/dolgoprudny"');
    const cityMarkup = renderToStaticMarkup(
      await RegionalCatalogPage({ slug: 'dolgoprudny', intent: 'sale' }),
    );
    expect(cityMarkup).toContain('<h1>Купить квартиру в Долгопрудном</h1>');
    expect(cityMarkup).toContain('href="/kupit-kvartiru/moskovskaya-oblast"');
  });
});
