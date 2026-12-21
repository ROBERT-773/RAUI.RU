import 'server-only';
import type { ListingCard, SearchDefinition } from '@raui/types/product';
import names from '../content/region-catalog-names.json';
import { regionGuides } from './editorial';
import { moscowDefinition, moscowPath } from './moscow-search';
import { apartmentSaleGroup } from './search-category';
import { readSearchGeoAreas } from './search-geo-definition';

export type RegionIntent = 'all' | 'sale' | 'long_rent';
export const dolgoprudnyCatalog = {
  slug: 'dolgoprudny',
  regionCode: 'moscow_oblast',
  locality: 'Долгопрудный',
  location: 'в Долгопрудном',
  path: '/kupit-kvartiru/dolgoprudny',
  rentPath: '/snyat-kvartiru/dolgoprudny',
} as const;
const locations: Record<string, { slug: string; location: string }> = names;
export const catalogRegions = regionGuides.map((guide) => {
  const location = locations[guide.code];
  if (!location) throw new Error('Missing catalog name for ' + guide.code);
  return {
    code: guide.code,
    name: guide.name,
    guidePath: guide.path,
    guideTitle: guide.title,
    ...location,
  };
});
export type CatalogRegion = (typeof catalogRegions)[number];
export function catalogRegionByCode(code: string | null | undefined) {
  return catalogRegions.find((region) => region.code === code);
}
// Keep the full editorial guide server-side. Only names already selected in
// the URL are needed while the browser is fetching the region directory.
export function selectedCatalogRegions(definition: SearchDefinition) {
  const selected = new Set(
    readSearchGeoAreas(definition.geoAreas)?.map((area) => area.regionCode),
  );
  if (definition.regionCode) selected.add(definition.regionCode);
  return catalogRegions
    .filter(({ code }) => selected.has(code))
    .map(({ code, name }) => ({ code, name }));
}
export function preferredCatalogRegion(cookies: {
  get(name: string): { value: string } | undefined;
}) {
  const value =
    cookies.get('raui_search_region')?.value ??
    cookies.get('raui_region')?.value;
  if (value === 'all' || value === '') return undefined;
  return catalogRegionByCode(value) ?? catalogRegionByCode('moscow');
}
export function catalogRegionBySlug(slug: string) {
  return catalogRegions.find((region) => region.slug === slug);
}
export function regionalCatalogPath(
  region: CatalogRegion,
  intent: RegionIntent = 'all',
) {
  if (intent === 'all') return '/region/' + region.slug;
  if (region.code === 'moscow') return moscowPath(intent)!;
  return (
    (intent === 'sale' ? '/kupit-kvartiru/' : '/snyat-kvartiru/') + region.slug
  );
}
export function nationalCatalogPath(intent: Exclude<RegionIntent, 'all'>) {
  return intent === 'sale' ? '/kupit' : '/snyat';
}
export function catalogTitle(
  region: Pick<CatalogRegion, 'location'> | null,
  intent: RegionIntent,
) {
  if (!region)
    return intent === 'sale'
      ? 'Продажа недвижимости в России'
      : 'Долгосрочная аренда недвижимости в России';
  const subject = {
    all: 'Недвижимость',
    sale: 'Купить квартиру',
    long_rent: 'Снять квартиру',
  }[intent];
  return subject + ' ' + region.location;
}
export function catalogDefinition(
  region: CatalogRegion | null,
  intent: RegionIntent,
): SearchDefinition {
  if (region?.code === 'moscow' && intent !== 'all')
    return moscowDefinition(intent);

  return {
    ...(region && { regionCode: region.code }),
    ...(intent !== 'all' && { dealType: intent }),
    ...(region && intent === 'sale' && { categoryGroup: apartmentSaleGroup }),
    ...(region && intent === 'long_rent' && { category: 'apartment' }),
    limit: 20,
  };
}
export function dolgoprudnyCatalogDefinition(
  limit = 20,
  dealType: 'sale' | 'long_rent' = 'sale',
): SearchDefinition {
  const { regionCode, locality } = dolgoprudnyCatalog;
  return {
    regionCode,
    locality,
    dealType,
    ...(dealType === 'sale'
      ? { categoryGroup: apartmentSaleGroup }
      : { category: 'apartment' }),
    limit,
  };
}

export function isDolgoprudnyRental(item: ListingCard) {
  return (
    item?.deal_type === 'long_rent' &&
    item.category === 'apartment' &&
    item.locality === dolgoprudnyCatalog.locality &&
    item.region_code === dolgoprudnyCatalog.regionCode
  );
}

export const dolgoprudnyRentLink = {
  href: dolgoprudnyCatalog.rentPath,
  label: catalogTitle(dolgoprudnyCatalog, 'long_rent'),
};

export type CatalogCounts = {
  items: {
    code: string;
    count: number;
    apartmentsForSale: number;
    apartmentsForRent: number;
  }[];
  totals: { sale: number; longRent: number };
};

export function inventoryCatalogPaths(inventory: CatalogCounts) {
  const number = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (
    !Array.isArray(inventory?.items) ||
    !number(inventory.totals?.sale) ||
    !number(inventory.totals?.longRent)
  )
    throw new Error('Invalid public catalog counts');
  const paths: string[] = [];
  if (inventory.totals.sale > 0) paths.push(nationalCatalogPath('sale'));
  if (inventory.totals.longRent > 0)
    paths.push(nationalCatalogPath('long_rent'));
  const seen = new Set<string>();
  for (const {
    code,
    count,
    apartmentsForSale,
    apartmentsForRent,
  } of inventory.items) {
    if (
      seen.has(code) ||
      ![count, apartmentsForSale, apartmentsForRent].every(number) ||
      apartmentsForSale + apartmentsForRent > count
    )
      throw new Error('Invalid regional catalog counts');
    seen.add(code);
    const region = catalogRegionByCode(code);
    if (!region || count === 0) continue;
    paths.push(regionalCatalogPath(region));
    if (apartmentsForSale > 0) paths.push(regionalCatalogPath(region, 'sale'));
    if (apartmentsForRent > 0)
      paths.push(regionalCatalogPath(region, 'long_rent'));
  }
  return paths;
}
