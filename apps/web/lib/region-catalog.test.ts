// @vitest-environment node
import { describe, expect, test } from 'vitest';
import {
  catalogDefinition,
  catalogRegionByCode,
  catalogRegionBySlug,
  catalogRegions,
  selectedCatalogRegions,
  catalogTitle,
  dolgoprudnyCatalog,
  dolgoprudnyCatalogDefinition,
  inventoryCatalogPaths,
  regionalCatalogPath,
  type CatalogCounts,
} from './region-catalog';
import { regionGuides } from './editorial';
import { regionCatalogSitemap, sitemapIndex } from './sitemap';

describe('canonical regional catalog', () => {
  test('only supplies labels for regions selected in the request', () => {
    expect(selectedCatalogRegions({})).toEqual([]);
    expect(selectedCatalogRegions({ regionCode: 'not-in-directory' })).toEqual(
      [],
    );
    expect(selectedCatalogRegions({ regionCode: 'moscow' })).toEqual([
      { code: 'moscow', name: 'Москва' },
    ]);
    expect(
      selectedCatalogRegions({
        geoAreas: [{ regionCode: 'moscow' }, { regionCode: 'moscow_oblast' }],
      }),
    ).toEqual(
      expect.arrayContaining([
        { code: 'moscow', name: 'Москва' },
        { code: 'moscow_oblast', name: 'Московская область' },
      ]),
    );
  });
  test('Dolgoprudny has a dedicated purchase catalog and enters the sitemap only with inventory', () => {
    expect(dolgoprudnyCatalogDefinition()).toEqual({
      regionCode: 'moscow_oblast',
      locality: 'Долгопрудный',
      dealType: 'sale',
      categoryGroup: 'apartments_for_sale',
      limit: 20,
    });
    expect(dolgoprudnyCatalogDefinition(1).limit).toBe(1);
    expect(catalogTitle(dolgoprudnyCatalog, 'sale')).toBe(
      'Купить квартиру в Долгопрудном',
    );
    const inventory = { totals: { sale: 0, longRent: 0 }, items: [] };
    const origin = 'https://example.test';
    expect(regionCatalogSitemap(inventory, origin)).not.toContain(
      dolgoprudnyCatalog.path,
    );
    expect(regionCatalogSitemap(inventory, origin, true)).toContain(
      `<loc>${origin}/kupit-kvartiru/dolgoprudny</loc>`,
    );
  });
  test('Dolgoprudny rentals and sales enter the sitemap independently', () => {
    expect(dolgoprudnyCatalogDefinition(1, 'long_rent')).toEqual({
      regionCode: 'moscow_oblast',
      locality: 'Долгопрудный',
      dealType: 'long_rent',
      category: 'apartment',
      limit: 1,
    });
    const counts = { totals: { sale: 0, longRent: 1 }, items: [] };
    const origin = 'https://example.test';
    const rentOnly = regionCatalogSitemap(counts, origin, false, true);
    expect(rentOnly).toContain(
      '<loc>https://example.test/snyat-kvartiru/dolgoprudny</loc>',
    );
    expect(rentOnly).not.toContain(dolgoprudnyCatalog.path);
    expect(regionCatalogSitemap(counts, origin, true)).not.toContain(
      dolgoprudnyCatalog.rentPath,
    );
  });
  test('each guide has three distinct destinations that carry its public region', () => {
    const paths = new Set<string>();
    expect(catalogRegions.map((r) => r.code).sort()).toEqual(
      regionGuides.map((r) => r.code).sort(),
    );
    for (const r of catalogRegions) {
      expect(catalogRegionByCode(r.code)).toBe(r);
      expect(catalogRegionBySlug(r.slug)).toBe(r);
      expect(r.location).toMatch(/^(?:в|во|на) /);
      for (const intent of ['all', 'sale', 'long_rent'] as const) {
        paths.add(regionalCatalogPath(r, intent));
        expect(catalogDefinition(r, intent)).toEqual(
          intent === 'all'
            ? { regionCode: r.code, limit: 20 }
            : {
                regionCode: r.code,
                dealType: intent,
                ...(intent === 'sale'
                  ? { categoryGroup: 'apartments_for_sale' }
                  : { category: 'apartment' }),
                limit: 20,
              },
        );
      }
    }
    expect(paths.size).toBe(3 * catalogRegions.length);
    expect(catalogRegionBySlug('toString')).toBeUndefined();
    const city = catalogRegionByCode('moscow')!;
    expect(regionalCatalogPath(city, 'sale')).toBe('/moskva/kupit-kvartiru');
    expect(regionalCatalogPath(catalogRegionByCode('moscow_oblast')!)).toBe(
      '/region/moskovskaya-oblast',
    );
    expect(catalogDefinition(null, 'long_rent')).toEqual({
      dealType: 'long_rent',
      limit: 20,
    });
    expect(catalogDefinition(null, 'sale')).toEqual({
      dealType: 'sale',
      limit: 20,
    });
  });
  test('sitemap includes only offers available for the exact section and handles incomplete inventory', () => {
    const inventory: CatalogCounts = {
      totals: { sale: 4, longRent: 2 },
      items: [
        {
          code: 'moscow',
          count: 3,
          apartmentsForSale: 1,
          apartmentsForRent: 0,
        },
        {
          code: 'tatarstan',
          count: 1,
          apartmentsForSale: 0,
          apartmentsForRent: 1,
        },
        {
          code: 'moscow_oblast',
          count: 1,
          apartmentsForSale: 0,
          apartmentsForRent: 0,
        },
        {
          code: 'adygea',
          count: 0,
          apartmentsForSale: 0,
          apartmentsForRent: 0,
        },
      ],
    };
    const paths = [
      '/kupit',
      '/snyat',
      '/region/moskva',
      '/moskva/kupit-kvartiru',
      '/region/tatarstan',
      '/snyat-kvartiru/tatarstan',
      '/region/moskovskaya-oblast',
    ];
    expect(inventoryCatalogPaths(inventory)).toEqual(paths);
    expect(
      regionCatalogSitemap(inventory, 'https://example.test'),
    ).not.toContain('/search?');
    for (const p of paths)
      expect(regionCatalogSitemap(inventory, 'https://example.test')).toContain(
        '<loc>https://example.test' + p + '</loc>',
      );
    expect(
      inventoryCatalogPaths({ totals: { sale: 0, longRent: 0 }, items: [] }),
    ).toEqual([]);
    expect(() =>
      inventoryCatalogPaths({
        ...inventory,
        items: [...inventory.items, inventory.items[0]!],
      }),
    ).toThrow();
    expect(() =>
      inventoryCatalogPaths({
        ...inventory,
        items: [
          {
            code: 'moscow',
            count: 1,
            apartmentsForSale: 1,
            apartmentsForRent: 1,
          },
        ],
      }),
    ).toThrow();
    expect(sitemapIndex([null], 'https://example.test')).toContain(
      '/sitemaps/regions.xml',
    );
  });
});
