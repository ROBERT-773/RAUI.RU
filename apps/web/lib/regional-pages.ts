import 'server-only';
import type { SearchDefinition, SearchPage } from '@raui/types/product';
import pages from '../content/regional-pages.json';

export type RegionPage = (typeof pages)[number];
export const regionalPages: readonly RegionPage[] = pages;
export function regionalPage(path: string) {
  return regionalPages.find((row) => row.path === path);
}
export function regionalSearch(page: RegionPage): SearchDefinition {
  if (!page.code || !page.path.startsWith('/goroda/'))
    throw new Error('Expected a city route');
  const base = { regionCode: page.code, locality: page.location, limit: 20 };
  switch (page.kind) {
    case 'index':
      return base;
    case 'office':
      return {
        ...base,
        category: 'commercial',
        dealType: 'long_rent',
        attributes: { commercial_property_type: 'Офис' },
      };
    case 'day':
      return { ...base, category: 'apartment', dealType: 'short_rent' };
    case 'rent':
      return { ...base, category: 'apartment', dealType: 'long_rent' };
    case 'buy':
      return {
        ...base,
        categoryGroup: 'apartments_for_sale',
        dealType: 'sale',
      };
    default:
      throw new Error('Unknown city selection');
  }
}
// A missing page, a truncated result or an index still catching up is not evidence of absence.
export function showFirst(
  page: Pick<SearchPage, 'items' | 'total' | 'cursor'> | null,
) {
  return page?.total === 0 && page.cursor === null && page.items.length === 0;
}
export function regionDescription(page: RegionPage) {
  return page.name + '. ' + page.headline + '. ' + (page.question || page.tip);
}
export function regionalLinks(page: RegionPage) {
  const nearby: Record<string, string[]> = {
    Москва: ['Московская область', 'Химки', 'Долгопрудный'],
    'Московская область': ['Долгопрудный', 'Химки', 'Мытищи'],
    Мытищи: ['Долгопрудный', 'Москва'],
    Долгопрудный: ['Мытищи', 'Химки'],
    Химки: ['Москва', 'Долгопрудный'],
  };
  return regionalPages.filter(
    (row) =>
      row.path !== page.path &&
      // The parent catalog already includes this rental link when an offer is live.
      !(
        page.path === '/snyat-kvartiru/moskovskaya-oblast' &&
        row.path === '/snyat-kvartiru/dolgoprudny'
      ) &&
      (row.cityPath === page.cityPath ||
        (row.kind === page.kind &&
          nearby[page.location]?.includes(row.location))),
  );
}
