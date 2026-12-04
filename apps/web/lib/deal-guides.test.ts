// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  dealGuides,
  dealGuideGroups,
  dealGuideHub,
  dealGuidePath,
  dealSource,
  findDealGuide,
  guideForListing,
} from './deal-guides';
import { editorialSitemap } from './sitemap';

describe('transaction guides', () => {
  test.each([
    ['proverka-doma', 'gisHousing'],
    ['proverka-uchastka', 'cadastreMap'],
    ['proverka-novostroyki', 'newBuildProjects'],
  ])('publishes the %s guide with its practical resource', (slug, source) => {
    const guide = findDealGuide(slug);
    expect(guide?.group).toBe('checks');
    expect(
      guide?.sections.flatMap((section) => section.sources ?? []),
    ).toContain(source);
  });

  test('every published guide has its own URL, related reading and supporting sources', () => {
    const sitemap = editorialSitemap('https://example.org');
    const paths = [dealGuideHub, ...dealGuides.map(dealGuidePath)];
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths)
      expect(
        sitemap.split('<loc>https://example.org' + path + '</loc>'),
      ).toHaveLength(2);
    for (const guide of dealGuides) {
      expect(dealGuideGroups.some((group) => group.code === guide.group)).toBe(
        true,
      );
      expect(guide.sections.length).toBeGreaterThanOrEqual(3);
      const ids = guide.sections.flatMap((s) => s.sources ?? []);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) expect(dealSource(id).href).toMatch(/^https:\/\//);
      for (const slug of guide.related) {
        expect(slug).not.toBe(guide.slug);
        expect(findDealGuide(slug)).toBeDefined();
      }
      if (guide.form) {
        const file = readFileSync(
          new URL(
            '../public/documents/deals/' + guide.form.file,
            import.meta.url,
          ),
        );
        expect(file.subarray(0, 2).toString()).toBe('PK');
        expect(file.includes(Buffer.from('word/document.xml'))).toBe(true);
      }
    }
    expect(findDealGuide('absent')).toBeUndefined();
  });
  test('the help attached to a listing matches the contract and the kind of property', () => {
    expect(guideForListing('apartment', 'sale')?.slug).toBe(
      'proverka-kvartiry',
    );
    expect(guideForListing('secondary', 'sale')?.slug).toBe(
      'proverka-kvartiry',
    );
    expect(guideForListing('apartment', 'long_rent')?.slug).toBe('naem-i-opis');
    for (const category of ['land', 'commercial', 'house', 'new_build'])
      expect(guideForListing(category, 'sale')).toBeUndefined();
    expect(guideForListing('apartment', 'short_rent')).toBeUndefined();
    expect(guideForListing('apartment', 'sale', 'primary')).toBeUndefined();
  });
});
