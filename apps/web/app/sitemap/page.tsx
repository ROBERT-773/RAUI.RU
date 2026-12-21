import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Breadcrumbs from '../../components/breadcrumbs';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import { catalogHref } from '../../lib/catalog-links';
import { hasDolgoprudnyRentals } from '../../lib/city-inventory';
import { sitemapListings } from '../../lib/sitemap-listings';
import {
  catalogRegionByCode,
  dolgoprudnyRentLink,
  nationalCatalogPath,
  regionalCatalogPath,
} from '../../lib/region-catalog';
import { site } from '../../lib/server';
import styles from './sitemap.module.css';
import { regionalPages } from '../../lib/regional-pages';

const title = 'Карта сайта';
const path = '/sitemap';

const info = {
  title: title + ' — РАУИ',
  description:
    'Разделы портала РАУИ: объявления, аренда, карта недвижимости, регионы, агенты и полезные материалы.',
  url: site + path,
};
type Params = { searchParams?: Promise<{ after?: string | string[] }> };

// Match the API's z.uuid() for after, including the nil and max UUIDs.
const sitemapCursor =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

async function pageCursor({ searchParams }: Params) {
  const after = (await searchParams)?.after;
  if (after === undefined) return undefined;
  if (typeof after !== 'string' || !sitemapCursor.test(after)) notFound();
  return after.toLowerCase();
}

function pageInfo(after?: string) {
  return after
    ? {
        ...info,
        title: 'Все объявления — РАУИ',
        url: info.url + '?after=' + after,
      }
    : info;
}

export async function generateMetadata(params: Params): Promise<Metadata> {
  const after = await pageCursor(params);
  return {
    ...publicPageMeta(pageInfo(after)),
    ...(after && { robots: { index: false, follow: true } }),
  };
}

const regionLinks = [
  'moscow',
  'moscow_oblast',
  'saint_petersburg',
  'adygea',
].flatMap((code) => {
  const region = catalogRegionByCode(code);
  return region
    ? [{ label: region.name, href: regionalCatalogPath(region) }]
    : [];
});

const groups = (showCityRent: boolean) => [
  {
    title: 'Недвижимость',
    links: [
      { label: 'Все объявления', href: '/search' },
      { label: 'Купить недвижимость', href: nationalCatalogPath('sale') },
      { label: 'Снять жильё надолго', href: nationalCatalogPath('long_rent') },
      {
        label: 'Снять квартиру посуточно',
        href: catalogHref({ dealType: 'short_rent', category: 'apartment' }),
      },
      { label: 'Поиск на карте', href: '/search?mode=map' },
    ],
  },
  {
    title: 'Города и регионы',
    links: [
      ...regionLinks,
      ...regionalPages
        .filter((p) => p.kind === 'index' && p.path.startsWith('/goroda/'))
        .map((p) => ({ label: p.location, href: p.path })),
      ...(showCityRent ? [dolgoprudnyRentLink] : []),
    ],
  },
  {
    title: 'Специалисты',
    links: [
      { label: 'Найти агента', href: '/professionals?kind=agent' },
      { label: 'Найти агентство', href: '/professionals?kind=agency' },
    ],
  },
  {
    title: 'Журнал и статьи',
    links: [
      { label: 'Журнал РАУИ', href: '/news' },
      { label: 'Статьи о недвижимости', href: '/articles' },
      { label: 'Документы для сделки', href: '/articles/sdelka' },
      { label: 'Жильё по регионам', href: '/articles/regions' },
    ],
  },
  {
    title: 'Сервисы и помощь',
    links: [
      { label: 'Сервисы для недвижимости', href: '/services' },
      {
        label: 'Узнать ориентир цены квартиры',
        href: '/services/apartment-prices',
      },
      { label: 'Правила размещения', href: '/support/placement-rules' },
      { label: 'Служба поддержки', href: '/support' },
    ],
  },
];

export default async function SitemapPage(params: Params = {}) {
  const after = await pageCursor(params);
  const incoming = await headers();
  const [showCityRent, listings] = await Promise.all([
    hasDolgoprudnyRentals(),
    sitemapListings(incoming, after),
  ]);
  return (
    <main id="content">
      <PublicPageMarkup
        info={pageInfo(after)}
        nonce={incoming.get('x-nonce')}
      />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: title, href: path },
        ]}
      />
      <h1>{title}</h1>
      <nav className={styles.groups} aria-label="Разделы РАУИ">
        {groups(showCityRent).map(({ title, links }) => (
          <section
            id={title === 'Города и регионы' ? 'cities' : undefined}
            className={styles.group}
            key={title}
          >
            <h2>{title}</h2>
            <ul>
              {links.map(({ label, href }) => (
                <li key={href}>
                  <a href={href}>{label}</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <section
        id="listings"
        className={styles.listings}
        aria-labelledby="sitemap-listings"
      >
        <h2 id="sitemap-listings">Все объявления</h2>
        {!listings ? (
          <p>
            Не удалось загрузить список.{' '}
            <a href="/search?region=all">Открыть поиск</a>
          </p>
        ) : listings.links.length ? (
          <ul>
            {listings.links.map(({ label, href }) => (
              <li key={href}>
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {after
              ? 'Больше объявлений нет.'
              : 'Опубликованных объявлений пока нет.'}
          </p>
        )}
        {after && <a href="/sitemap#listings">К началу списка</a>}
        {listings?.next && (
          <a href={listings.next} rel="next">
            Следующие объявления →
          </a>
        )}
      </section>
      <p className={styles.xml}>
        <a href="/sitemap.xml">XML-карта для поисковых роботов</a>
      </p>
    </main>
  );
}
