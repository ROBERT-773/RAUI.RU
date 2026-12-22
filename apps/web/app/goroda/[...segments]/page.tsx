import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import {
  regionalPage,
  regionalSearch,
  regionDescription,
  showFirst,
} from '../../../lib/regional-pages';
import { selectedCatalogRegions } from '../../../lib/region-catalog';
import { catalogHref } from '../../../lib/catalog-links';
import { site, searchCatalog } from '../../../lib/server';
import { BackendRateLimitError } from '../../../lib/backend';
import RegionalNotes from '../../../components/regional-notes';
import Breadcrumbs from '../../../components/breadcrumbs';
import SearchProduct from '../../../components/search';
import PublicRateLimit from '../../../components/public-rate-limit';
import CatalogUnavailable from '../../../components/catalog-unavailable';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ segments: string[] }> };
async function pathFor(params: Props['params']) {
  const { segments } = await params;
  if (!segments.length || segments.some((s) => !/^[a-z-]+$/.test(s)))
    notFound();
  return '/goroda/' + segments.join('/');
}
const read = cache(async (path: string) => {
  const page = regionalPage(path) ?? notFound();
  const definition = regionalSearch(page);
  const result = await searchCatalog(definition, true).catch(
    (error: unknown) => {
      if (error instanceof BackendRateLimitError) return error;
      throw error;
    },
  );
  const info = {
    title: page.name,
    description: regionDescription(page),
    url: site + page.path,
  };
  return { page, definition, result, info };
});
export async function generateMetadata({ params }: Props) {
  const { info, result } = await read(await pathFor(params));
  return {
    ...publicPageMeta(info),
    robots: {
      index: !!result && !(result instanceof BackendRateLimitError),
      follow: true,
    },
  };
}
export default async function CityPage({ params }: Props) {
  const { page, definition, result, info } = await read(await pathFor(params));
  if (!result) return <CatalogUnavailable title={page.name} />;
  if (result instanceof BackendRateLimitError)
    return (
      <PublicRateLimit
        title={page.name}
        retryAfterSeconds={result.retryAfterSeconds}
      />
    );
  const nonce = (await headers()).get('x-nonce');
  const crumbs = [
    { label: 'Главная', href: '/' },
    { label: 'Города', href: '/sitemap#cities' },
  ];
  if (page.path !== page.cityPath)
    crumbs.push({ label: page.location, href: page.cityPath });
  crumbs.push({ label: page.name, href: page.path });
  return (
    <main id="content">
      <PublicPageMarkup info={info} nonce={nonce} />
      <Breadcrumbs items={crumbs} />
      {result.items.length > 0 ? (
        <SearchProduct
          compactCatalog
          title={page.name}
          initialDefinition={definition}
          selectedRegions={selectedCatalogRegions(definition)}
          initialPage={result}
        />
      ) : (
        <h1>{page.name}</h1>
      )}
      <RegionalNotes page={page} first={showFirst(result)} nonce={nonce} />
      <p>
        <Link prefetch={false} href={catalogHref(definition)}>
          Изменить параметры поиска
        </Link>
      </p>
    </main>
  );
}
