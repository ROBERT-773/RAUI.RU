import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Breadcrumbs from '../../components/breadcrumbs';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import { catalogHref } from '../../lib/catalog-links';
import {
  catalogRegionByCode,
  nationalCatalogPath,
  regionalCatalogPath,
} from '../../lib/region-catalog';
import { site } from '../../lib/server';
import styles from './sitemap.module.css';

const title = 'Карта сайта';
const path = '/sitemap';

const info = {
  title: title + ' — РАУИ',
  description:
    'Разделы портала РАУИ: объявления, аренда, карта недвижимости, регионы, агенты и полезные материалы.',
  url: site + path,
};
export const metadata: Metadata = publicPageMeta(info);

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

const groups = [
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
  { title: 'Города и регионы', links: regionLinks },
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

export default async function SitemapPage() {
  return (
    <main id="content">
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: title, href: path },
        ]}
      />
      <h1>{title}</h1>
      <nav className={styles.groups} aria-label="Разделы РАУИ">
        {groups.map(({ title, links }) => (
          <section className={styles.group} key={title}>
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
      <p className={styles.xml}>
        <a href="/sitemap.xml">XML-карта для поисковых роботов</a>
      </p>
    </main>
  );
}
