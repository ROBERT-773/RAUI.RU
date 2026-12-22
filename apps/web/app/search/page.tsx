import { cookies, headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import {
  preferredCatalogRegion,
  selectedCatalogRegions,
} from '../../lib/region-catalog';
import { replaceRegion } from '../../lib/region-route';
import type { Metadata } from 'next';
import { PageBreadcrumbs } from '../../components/breadcrumbs';
import { site } from '../../lib/server';
import {
  decodeSearchDefinition,
  normalizeSearchDefinition,
} from '../../lib/search-url-definition';
import { apartmentSaleGroup } from '../../lib/search-category';
import { parseMoveInBudget } from '../../lib/search-filter-capabilities';
import { readLongRentDuration } from '../../lib/rental-facts';
import { searchCategories } from '../../lib/labels';
import Link from 'next/link';
import { countrysideHref, readCountryside } from '../../lib/countryside';
import SearchProduct from '../../components/search';
import CatalogUnavailable from '../../components/catalog-unavailable';
import PublicRateLimit from '../../components/public-rate-limit';
import { BackendRateLimitError } from '../../lib/backend';
const info = {
  url: site + '/search',
  title: 'Поиск недвижимости — RAUI.RU',
  description:
    'Найдите недвижимость для покупки или аренды. Выберите район, цену и характеристики объекта, сравните объявления в списке и на карте.',
};
export const metadata: Metadata = {
  ...publicPageMeta(info),
  robots: { index: false, follow: true },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    definition?: string;
    mode?: string;
    filters?: string;
    metro?: string | string[];
    q?: string;
    deal?: string;
    category?: string;
    categoryGroup?: string;
    longRentDuration?: string;
    city?: string;
    locality?: string;
    region?: string;
    budget?: string;
    moveInMax?: string;
    noCommission?: string;
    sellerType?: string;
  }>;
}) {
  const {
    definition,
    mode,
    filters,
    metro,
    q,
    deal,
    category,
    categoryGroup,
    longRentDuration,
    city,
    locality,
    region,
    budget,
    moveInMax,
    noCommission,
    sellerType,
  } = await searchParams;
  let initial: import('@raui/types/product').SearchDefinition = { limit: 20 };
  if (deal === 'sale' || deal === 'long_rent' || deal === 'short_rent')
    initial.dealType = deal;
  if (category && searchCategories.some(({ code }) => code === category))
    initial.category = category;
  if (categoryGroup === apartmentSaleGroup)
    initial.categoryGroup = categoryGroup;
  const duration = readLongRentDuration(longRentDuration);
  if (duration) initial.longRentDuration = duration;
  if (
    typeof region === 'string' &&
    region !== 'all' &&
    /^[a-z][a-z0-9_]{0,49}$/.test(region)
  )
    initial.regionCode = region;
  if (
    initial.regionCode &&
    typeof locality === 'string' &&
    locality.trim() &&
    locality.length <= 150 &&
    !/\p{Cc}/u.test(locality)
  )
    initial.locality = locality.trim();
  if (
    region !== 'all' &&
    typeof metro === 'string' &&
    metro.trim() &&
    metro.trim().length <= 100
  )
    initial.attributes = { metro: metro.trim() };
  if (region !== 'all' && Array.isArray(metro) && metro.length <= 300) {
    const names = [
      ...new Set(
        metro
          .map((name) => name.trim())
          .filter((name) => name && name.length <= 150),
      ),
    ];
    if (names.length) initial.metroStations = names;
  }
  if (city === 'moscow' && region === undefined) initial.locality = 'Москва';
  if (typeof q === 'string' && q.trim()) initial.q = q.trim().slice(0, 200);
  if (typeof budget === 'string' && /^[1-9][0-9]{0,13}$/.test(budget))
    initial.price = { max: Number(budget) };
  if (typeof moveInMax === 'string') {
    const amount = parseMoveInBudget(moveInMax);
    if (amount !== undefined) initial.moveInMax = amount;
  }
  if (noCommission === '1' || noCommission === 'true')
    initial.noCommission = true;
  if (sellerType === 'owner') initial.sellerType = sellerType;
  if (typeof definition === 'string') {
    const decoded = decodeSearchDefinition(definition);
    if (decoded)
      initial =
        region === 'all' || region === '' || initial.regionCode
          ? replaceRegion(decoded, {
              code: initial.regionCode ?? '',
              ...(initial.locality && { locality: initial.locality }),
            })
          : decoded;
  }
  initial = normalizeSearchDefinition(initial);
  if (
    mode === 'map' &&
    region !== 'all' &&
    region !== '' &&
    !definition &&
    !initial.regionCode &&
    !initial.locality &&
    !q
  ) {
    const preferences = await cookies();
    const region = preferredCatalogRegion(preferences);
    if (region) initial.regionCode = region.code;
  }
  const rural =
    typeof initial.ruralPath === 'string'
      ? await readCountryside(initial.ruralPath)
      : null;
  if (typeof initial.ruralPath === 'string' && !rural)
    return <CatalogUnavailable title="Поиск недвижимости" />;
  if (rural instanceof BackendRateLimitError)
    return (
      <PublicRateLimit
        title="Поиск недвижимости"
        retryAfterSeconds={rural.retryAfterSeconds}
      />
    );
  return (
    <main id="content">
      <PublicPageMarkup
        info={info}
        nonce={(await headers()).get('x-nonce')}
        type="SearchResultsPage"
      />
      <PageBreadcrumbs title={rural?.title ?? 'Поиск недвижимости'} />
      <SearchProduct
        {...(rural && {
          title: rural.title,
          rural: {
            category: rural.category,
            areaName: rural.areaName,
            cityName: rural.cityName,
          },
        })}
        initialDefinition={initial}
        selectedRegions={selectedCatalogRegions(initial)}
        initialMode={mode === 'map' ? 'map' : 'list'}
        initialFiltersOpen={filters === '1'}
      >
        {rural && (
          <nav className="catalog-navigation" aria-label="Разделы каталога">
            <Link href={countrysideHref(rural.key)}>
              Открыть раздел каталога
            </Link>
            <Link href="/search">Поиск по всему порталу</Link>
          </nav>
        )}
      </SearchProduct>
    </main>
  );
}
