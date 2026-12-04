import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Breadcrumbs from './breadcrumbs';
import SearchProduct from './search';
import { countrysideHref } from '../lib/countryside';
import { catalogHref } from '../lib/catalog-links';
import {
  catalogRegionBySlug,
  catalogTitle,
  catalogDefinition,
  nationalCatalogPath,
  regionalCatalogPath,
  type RegionIntent,
} from '../lib/region-catalog';
import { searchCatalog, site } from '../lib/server';

export type RegionParams = { params: Promise<{ region: string }> };
const readCatalog = cache(async (slug: string | null, intent: RegionIntent) => {
  const region =
    slug === null ? null : (catalogRegionBySlug(slug) ?? notFound());
  if (!region && intent === 'all') notFound();
  const definition = catalogDefinition(region, intent);
  const result = await searchCatalog(definition);
  if (!result) throw new Error('Public catalog search unavailable');
  const title = catalogTitle(region, intent);
  const path = region
    ? regionalCatalogPath(region, intent)
    : nationalCatalogPath(intent === 'long_rent' ? 'long_rent' : 'sale');
  const description = region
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
  return { region, definition, result, title, path, description };
});
export async function catalogMetadata(
  slug: string | null,
  intent: RegionIntent,
): Promise<Metadata> {
  const { title, description, path, result } = await readCatalog(slug, intent);
  return {
    title,
    description,
    alternates: { canonical: site + path },
    robots: { index: result.items.length > 0, follow: true },
    openGraph: { title, description, url: site + path },
  };
}
export default async function RegionalCatalogPage({
  slug,
  intent,
}: {
  slug: string | null;
  intent: RegionIntent;
}) {
  const { region, definition, result, title, path } = await readCatalog(
    slug,
    intent,
  );
  const crumbs = [{ label: 'Главная', href: '/' }];
  if (region && intent !== 'all')
    crumbs.push({ label: region.name, href: regionalCatalogPath(region) });
  crumbs.push({ label: title, href: path });
  return (
    <main id="content">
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
                aria-current={intent === 'sale' ? 'page' : undefined}
              >
                Купить квартиру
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
