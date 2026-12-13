// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseHousingNews } from './housing-news';
import { editorialSitemap } from './sitemap';

const now = new Date('2026-11-26T18:00:00Z');
const stamp = '2026-11-26T11:05:00Z';
const article = {
  source: 'cbr',
  title: 'Как меняется ипотека',
  url: 'https://www.cbr.ru/press/event/?id=11',
  published: stamp,
};

describe('официальные публикации о жилье', () => {
  it('serves a single credible date, title and publisher link per story', () => {
    const feed = parseHousingNews(
      {
        format: 1,
        checked: { cbr: stamp },
        items: [
          article,
          article,
          { ...article, url: 'https://other.example/press/event/?id=11' },
          {
            ...article,
            url: 'https://www.cbr.ru/press/event/?id=12',
            published: '2020-01-01T00:00:00Z',
          },
          {
            ...article,
            url: 'https://www.cbr.ru/press/event/?id=13',
            published: '2030-01-01T00:00:00Z',
          },
          { ...article, url: 'https://www.cbr.ru/some-other-page/?id=14' },
        ],
      },
      now,
    );
    expect(feed.items).toEqual([article]);
    expect(feed.checked).toEqual({ cbr: stamp });
    expect(parseHousingNews(null, now)).toEqual({ items: [], checked: {} });
  });

  it('lists the news section once alongside the original articles', () => {
    const xml = editorialSitemap('https://example.test');
    expect(
      xml.match(/<loc>https:\/\/example\.test\/news<\/loc>/g),
    ).toHaveLength(1);
    expect(xml).toContain('/articles/item/11</loc>');
  });
});
