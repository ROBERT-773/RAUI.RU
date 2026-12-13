import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { RuralCatalogPage, SearchDefinition } from '@raui/types/product';
import { backendFetch } from './backend';
export const countrysideBase = '/kupit-dom-dacha-zemelnye_uchastki';
export function countrysideHref(key: string) {
  return countrysideBase + (key === '/' ? '' : key);
}
export const readCountryside = cache(
  async (key: string): Promise<RuralCatalogPage> => {
    if (key.length > 400 || !/^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)?$/.test(key))
      notFound();
    const res = await backendFetch(
      '/v1/search/countryside?' + new URLSearchParams({ path: key }),
      await headers(),
    );
    if (res.status === 404) notFound();
    if (!res.ok) throw Error('Countryside directory unavailable');
    return res.json();
  },
);
export function countrysideDefinition(
  node: RuralCatalogPage,
): SearchDefinition {
  return {
    ruralPath: node.key,
    dealType: 'sale',
    ...(node.regionCode && { regionCode: node.regionCode }),
    ...(node.category && { category: node.category }),
  };
}
