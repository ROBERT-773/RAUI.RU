// @vitest-environment node
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  archiveArticles,
  editorialDate,
  findArchivedArticle,
  findRegionGuide,
  housingPriceFiles,
  regionGuides,
} from './editorial';
import { editorialSitemap, sitemapIndex } from './sitemap';

describe('public articles', () => {
  test('a capture date can be used at the end of a sentence', () => {
    expect(editorialDate('2018-07-21') + '.').toBe('21 июля 2018 года.');
  });

  test('the historical CMS introductions and creation times belong to their own articles', () => {
    expect(archiveArticles).toHaveLength(22);
    expect(new Set(archiveArticles.map((a) => a.intro)).size).toBe(22);
    for (const article of archiveArticles) {
      expect(
        article.intro.startsWith(article.description.replace(/…$/u, '')),
      ).toBe(true);
      expect(article.intro).not.toMatch(/<[^>]+>/u);
      expect(Date.parse(article.createdAt)).toBeLessThan(
        Date.parse(article.captured),
      );
    }
    const original = findArchivedArticle('11')!;
    expect(original.intro).toContain(
      'Проблема приобретения собственного жилья',
    );
    expect(original.createdAt).toBe('2016-08-09T01:01:34+03:00');
    expect(editorialDate(original.createdAt)).toBe('9 августа 2016 года');
  });

  test('every regional reading exercise has its own text and a linked source', () => {
    expect(
      new Set(regionGuides.map((guide) => guide.readersCheck.heading)).size,
    ).toBe(regionGuides.length);
    expect(
      new Set(regionGuides.map((guide) => guide.readersCheck.body)).size,
    ).toBe(regionGuides.length);
    for (const { readersCheck } of regionGuides) {
      expect(readersCheck.body.length).toBeGreaterThan(140);
      expect(readersCheck.sources.length).toBeGreaterThan(0);
      for (const { label, href } of readersCheck.sources) {
        expect(label.trim().length).toBeGreaterThan(8);
        expect(new URL(href).protocol).toBe('https:');
      }
    }
    expect(findRegionGuide('altai-krai')?.title).toBe(
      'Барнаул или Бийск. Как сравнить квартиры перед переездом',
    );
  });

  test('the original published address opens the full article', () => {
    const article = findArchivedArticle('11');
    expect(article?.title).toContain('Как не ошибиться с выбором застройщика');
    expect(article?.html).toContain(
      'Основные признаки потенциального долгостроя',
    );
    expect(article?.path).toBe('/articles/item/11');
    expect(findArchivedArticle('011')).toBeUndefined();
    expect(findArchivedArticle('unknown')).toBeUndefined();
    expect(new Set(archiveArticles.map((a) => a.path)).size).toBe(
      archiveArticles.length,
    );
    for (const a of archiveArticles) {
      expect(a.html).not.toMatch(
        /<script\b|<iframe\b|\bonclick=|javascript:|clck\.yandex|<form\b/i,
      );
      expect(a.html.length).toBeGreaterThan(300);
    }
  });

  test('every region in the portal has its own guide and local advice', () => {
    const dir = fileURLToPath(
      new URL('../../api/config/regions/', import.meta.url),
    );
    const codes = readdirSync(dir)
      .filter((name) => name.endsWith('.yaml'))
      .map((name) => name.slice(0, -5))
      .sort();
    expect(regionGuides.map((g) => g.code).sort()).toEqual(codes);
    expect(new Set(regionGuides.map((g) => g.description)).size).toBe(
      codes.length,
    );
    expect(new Set(regionGuides.map((g) => g.advice)).size).toBe(codes.length);
    for (const guide of regionGuides) {
      expect(findRegionGuide(guide.slug)).toBe(guide);
      expect(guide.description.length).toBeGreaterThan(60);
      expect(guide.advice.length).toBeGreaterThan(100);
      expect(guide.source).toMatch(/^https:\/\//);
    }
    expect(findRegionGuide('unknown')).toBeUndefined();
  });

  test('regional comparisons cite the two preserved Rosstat workbooks and the matching quarter', () => {
    expect(findRegionGuide('tatarstan')).toMatchObject({
      primary: 204.7,
      resale: 179.3,
      source: 'https://rosstat.gov.ru/statistics/price',
    });
    expect(findRegionGuide('tyumen')).toMatchObject({
      primary: 137.4,
      resale: 121.3,
    });
    expect(findRegionGuide('arkhangelsk')).toMatchObject({
      primary: 148.9,
      resale: 117.9,
    });
    expect(findRegionGuide('chukotka')).toMatchObject({
      primary: null,
      resale: null,
    });
    for (const [href, expected] of [
      [
        housingPriceFiles.primary,
        '803c7ea342ed7770a93ab6477fd591b48b7d0b4b9a9bf5e3d579e9761fb07d21',
      ],
      [
        housingPriceFiles.resale,
        '3a6c97e9a59a26843e9557b1a54ec40450282af105cb32863289de9384e8c264',
      ],
    ] as const) {
      const file = new URL('../public' + href, import.meta.url);
      expect(
        createHash('sha256').update(readFileSync(file)).digest('hex'),
      ).toBe(expected);
    }
    expect(findArchivedArticle('17')?.html).toContain('epp.genproc.gov.ru');
  });

  test('search engines can reach each canonical address without listing pagination', () => {
    const origin = 'https://example.test';
    expect(sitemapIndex([null], origin)).toContain(
      origin + '/sitemaps/articles.xml',
    );
    const xml = editorialSitemap(origin);
    const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(
      (match) => match[1],
    );
    expect(urls).toContain(origin + '/articles');
    expect(urls).toEqual(
      expect.arrayContaining(
        [...archiveArticles, ...regionGuides].map((a) => origin + a.path),
      ),
    );
    expect(new Set(urls).size).toBe(urls.length);
    expect(xml).not.toContain('/search?');
  });
});
