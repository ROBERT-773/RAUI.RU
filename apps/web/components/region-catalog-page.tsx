import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Breadcrumbs from './breadcrumbs';
import SearchProduct from './search';
import { countrysideHref } from '../lib/countryside';
import { catalogHref } from '../lib/catalog-links';
import {
  catalogRegionByCode,
  catalogRegionBySlug,
  catalogTitle,
  catalogDefinition,
  dolgoprudnyCatalog,
  dolgoprudnyCatalogDefinition,
  nationalCatalogPath,
  regionalCatalogPath,
  type RegionIntent,
} from '../lib/region-catalog';
import { searchCatalog, site } from '../lib/server';
import { BackendRateLimitError } from '../lib/backend';
import { publicPageMeta, PublicPageMarkup } from './public-page-meta';
import PublicRateLimit from './public-rate-limit';

export type RegionParams = { params: Promise<{ region: string }> };
const readCatalog = cache(async (slug: string | null, intent: RegionIntent) => {
  const locality =
    intent === 'sale' && slug === dolgoprudnyCatalog.slug
      ? dolgoprudnyCatalog
      : null;
  const region =
    slug === null
      ? null
      : ((locality
          ? catalogRegionByCode(locality.regionCode)
          : catalogRegionBySlug(slug)) ?? notFound());
  if (!region && intent === 'all') notFound();
  const definition = locality
    ? dolgoprudnyCatalogDefinition()
    : catalogDefinition(region, intent);
  const result = await searchCatalog(definition, true).catch(
    (error: unknown) => {
      if (error instanceof BackendRateLimitError) return error;
      throw error;
    },
  );
  if (!result) throw new Error('Public catalog search unavailable');
  const title = catalogTitle(locality ?? region, intent);
  const path =
    locality?.path ??
    (region
      ? regionalCatalogPath(region, intent)
      : nationalCatalogPath(intent === 'long_rent' ? 'long_rent' : 'sale'));
  const description = locality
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
  return { region, locality, definition, result, title, path, description };
});
export async function catalogMetadata(
  slug: string | null,
  intent: RegionIntent,
): Promise<Metadata> {
  const { title, description, path, result } = await readCatalog(slug, intent);
  return {
    ...publicPageMeta({ title, description, url: site + path }),
    robots: {
      index:
        !(result instanceof BackendRateLimitError) && result.items.length > 0,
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
  const { region, locality, definition, result, title, path, description } =
    await readCatalog(slug, intent);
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
      label: catalogTitle(region, 'sale'),
      href: regionalCatalogPath(region, 'sale'),
    });
  crumbs.push({ label: title, href: path });
  return (
    <main id="content">
      <PublicPageMarkup
        info={{ title, description, url: site + path }}
        nonce={(await headers()).get('x-nonce')}
      />
      <Breadcrumbs items={crumbs} />
      <SearchProduct
        title={title}
        initialDefinition={definition}
        initialPage={result}
      >
        <nav className="catalog-navigation" aria-label="Разделы каталога">
          {region ? (
            <>
              <Link
                href={regionalCatalogPath(region)}
                aria-current={intent === 'all' ? 'page' : undefined}
              >
                Все объекты региона
              </Link>
              <Link
                href={regionalCatalogPath(region, 'sale')}
                aria-current={
                  intent === 'sale' && !locality ? 'page' : undefined
                }
              >
                {locality ? 'Квартиры по всей области' : 'Купить квартиру'}
              </Link>
              <Link
                href={regionalCatalogPath(region, 'long_rent')}
                aria-current={intent === 'long_rent' ? 'page' : undefined}
              >
                Снять надолго
              </Link>
            </>
          ) : (
            <>
              <Link
                href={nationalCatalogPath('sale')}
                aria-current={intent === 'sale' ? 'page' : undefined}
              >
                Продажа
              </Link>
              <Link
                href={nationalCatalogPath('long_rent')}
                aria-current={intent === 'long_rent' ? 'page' : undefined}
              >
                Долгосрочная аренда
              </Link>
            </>
          )}
          {intent !== 'long_rent' && (
            <Link href={countrysideHref(region ? '/' + region.slug : '/')}>
              Купить дом или участок
            </Link>
          )}
          {!locality &&
            intent === 'sale' &&
            region?.code === dolgoprudnyCatalog.regionCode && (
              <Link href={dolgoprudnyCatalog.path}>
                Купить квартиру в Долгопрудном
              </Link>
            )}
          <Link href={catalogHref(definition) + '&mode=map'}>На карте</Link>
        </nav>
      </SearchProduct>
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
