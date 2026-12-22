import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Breadcrumbs from './breadcrumbs';
import SearchProduct from './search';
import { countrysideHref } from '../lib/countryside';
import styles from './region-catalog-page.module.css';
import {
  catalogRegionByCode,
  selectedCatalogRegions,
  catalogRegionBySlug,
  catalogTitle,
  catalogDefinition,
  dolgoprudnyCatalog,
  dolgoprudnyCatalogDefinition,
  dolgoprudnyRentLink,
  isDolgoprudnyRental,
  nationalCatalogPath,
  regionalCatalogPath,
  type RegionIntent,
} from '../lib/region-catalog';
import { searchCatalog, site } from '../lib/server';
import { hasDolgoprudnyRentals } from '../lib/city-inventory';
import { BackendRateLimitError } from '../lib/backend';
import { publicPageMeta, PublicPageMarkup } from './public-page-meta';
import PublicRateLimit from './public-rate-limit';
import CatalogUnavailable from './catalog-unavailable';
import RegionalNotes from './regional-notes';
import {
  regionalPage,
  regionDescription,
  showFirst,
} from '../lib/regional-pages';
import { catalogHref } from '../lib/catalog-links';

export type RegionParams = { params: Promise<{ region: string }> };
const readCatalog = cache(async (slug: string | null, intent: RegionIntent) => {
  const locality =
    intent !== 'all' && slug === dolgoprudnyCatalog.slug
      ? dolgoprudnyCatalog
      : null;
  const region =
    slug === null
      ? null
      : ((locality
          ? catalogRegionByCode(locality.regionCode)
          : catalogRegionBySlug(slug)) ?? notFound());
  if (!region && intent === 'all') notFound();
  const definition =
    locality && intent !== 'all'
      ? dolgoprudnyCatalogDefinition(20, intent)
      : catalogDefinition(region, intent);
  let result = await searchCatalog(definition, true).catch((error: unknown) => {
    if (error instanceof BackendRateLimitError) return error;
    throw error;
  });
  const cityRent = locality && intent === 'long_rent';
  let filtered = false;
  if (cityRent && result && !(result instanceof BackendRateLimitError)) {
    const items = result.items.filter(isDolgoprudnyRental);
    if (items.length !== result.items.length) {
      filtered = true;
      result = {
        ...result,
        items,
        total: items.length,
        cursor: null,
        facets: {},
      };
    }
  }
  const title = catalogTitle(locality ?? region, intent);
  const path =
    (cityRent ? dolgoprudnyCatalog.rentPath : locality?.path) ??
    (region
      ? regionalCatalogPath(region, intent)
      : nationalCatalogPath(intent === 'long_rent' ? 'long_rent' : 'sale'));
  const description = cityRent
    ? 'Снять квартиру в Долгопрудном на длительный срок. Сравните цены за месяц, площадь и расположение на карте, узнайте условия аренды и свяжитесь с автором объявления.'
    : locality
      ? 'Квартиры в продаже в Долгопрудном. Сравните цены, площадь и адреса объявлений. Посмотрите подходящие квартиры на карте.'
      : region
        ? {
            all: 'Объявления о продаже и аренде недвижимости',
            sale: 'Квартиры в продаже',
            long_rent: 'Квартиры для долгосрочной аренды',
          }[intent] +
          ' ' +
          region.location +
          '. Посмотрите адреса и цены, выберите район или откройте предложения на карте.'
        : title +
          '. Выберите регион, вид объекта и цену, чтобы открыть подходящие объявления.';
  const page = regionalPage(path);
  const first =
    !!page &&
    !filtered &&
    !!result &&
    !(result instanceof BackendRateLimitError) &&
    showFirst(result);
  return {
    region,
    locality,
    definition,
    result,
    title,
    path,
    description: page ? regionDescription(page) : description,
    page,
    first,
  };
});
export async function catalogMetadata(
  slug: string | null,
  intent: RegionIntent,
): Promise<Metadata> {
  const { title, description, path, result, first } = await readCatalog(
    slug,
    intent,
  );
  return {
    ...publicPageMeta({ title, description, url: site + path }),
    robots: {
      index:
        !!result &&
        !(result instanceof BackendRateLimitError) &&
        (result.items.length > 0 || first),
      follow: true,
    },
  };
}
export default async function RegionalCatalogPage({
  slug,
  intent,
}: {
  slug: string | null;
  intent: RegionIntent;
}) {
  const {
    region,
    locality,
    definition,
    result,
    title,
    path,
    description,
    page,
    first,
  } = await readCatalog(slug, intent);
  if (!result) return <CatalogUnavailable title={title} />;
  if (result instanceof BackendRateLimitError)
    return (
      <PublicRateLimit
        title={title}
        retryAfterSeconds={result.retryAfterSeconds}
      />
    );
  const crumbs = [{ label: 'Главная', href: '/' }];
  if (region && intent !== 'all')
    crumbs.push({ label: region.name, href: regionalCatalogPath(region) });
  if (locality && region)
    crumbs.push({
      label: catalogTitle(region, intent),
      href: regionalCatalogPath(region, intent),
    });
  crumbs.push({ label: title, href: path });
  const related = region
    ? [
        { href: regionalCatalogPath(region), label: 'Все объекты региона' },
        {
          href: regionalCatalogPath(region, 'sale'),
          label: locality ? 'Купить квартиру в области' : 'Купить квартиру',
        },
        {
          href: regionalCatalogPath(region, 'long_rent'),
          label: locality ? 'Снять квартиру в области' : 'Снять надолго',
        },
      ]
    : [
        { href: nationalCatalogPath('sale'), label: 'Купить недвижимость' },
        { href: nationalCatalogPath('long_rent'), label: 'Снять надолго' },
      ];
  if (intent !== 'long_rent')
    related.push({
      href: countrysideHref(region ? '/' + region.slug : '/'),
      label: 'Купить дом или участок',
    });
  if (
    !locality &&
    intent === 'sale' &&
    region?.code === dolgoprudnyCatalog.regionCode
  )
    related.push({
      href: dolgoprudnyCatalog.path,
      label: 'Купить квартиру в Долгопрудном',
    });
  if (
    !locality &&
    intent !== 'sale' &&
    (!region || region.code === dolgoprudnyCatalog.regionCode) &&
    (await hasDolgoprudnyRentals(result))
  )
    related.push(dolgoprudnyRentLink);
  return (
    <main
      id="content"
      className={styles.catalog}
      data-region-root={intent === 'all' || undefined}
    >
      <PublicPageMarkup
        info={{ title, description, url: site + path }}
        nonce={(await headers()).get('x-nonce')}
      />
      <Breadcrumbs items={crumbs} />
      {first ? (
        <>
          <h1>{title}</h1>
          <Link prefetch={false} href={catalogHref(definition)}>
            Изменить параметры поиска
          </Link>
        </>
      ) : (
        <SearchProduct
          compactCatalog={!!page}
          title={title}
          initialDefinition={definition}
          selectedRegions={selectedCatalogRegions(definition)}
          initialPage={result}
        />
      )}
      {page && (
        <RegionalNotes
          page={page}
          first={first}
          nonce={(await headers()).get('x-nonce')}
        />
      )}
      <nav className={styles.related} aria-label="Разделы каталога">
        <h2>Другие разделы</h2>
        {related
          .filter((link) => link.href !== path)
          .map(({ href, label }) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
      </nav>
      {region && (
        <p>
          <Link href={region.guidePath}>
            Что учесть при выборе жилья {region.location}
          </Link>
        </p>
      )}
    </main>
  );
}
