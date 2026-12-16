import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../../components/public-page-meta';
import Link from 'next/link';
import Breadcrumbs from '../../../../components/breadcrumbs';
import SearchProduct from '../../../../components/search';
import {
  countrysideDefinition,
  countrysideHref,
  readCountryside,
} from '../../../../lib/countryside';
import { catalogHref } from '../../../../lib/catalog-links';
import {
  catalogRegionByCode,
  regionalCatalogPath,
} from '../../../../lib/region-catalog';
import { searchCatalog, site } from '../../../../lib/server';
import styles from './rural.module.css';

type Props = { params: Promise<{ segments?: string[] }> };
const load = cache(async (key: string) => {
  const node = await readCountryside(key);
  const definition = countrysideDefinition(node);
  const results = await searchCatalog(definition);
  if (!results) throw Error('Countryside listings unavailable');
  const info = {
    title: node.title,
    url: site + countrysideHref(node.key),
    description:
      node.title +
      '. Объявления о продаже с ценами, адресами и расположением на карте.',
  };
  return { node, definition, results, info };
});
async function pathFor(params: Props['params']) {
  return '/' + ((await params).segments ?? []).join('/');
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { info, results } = await load(await pathFor(params));
  return {
    ...publicPageMeta(info),
    robots: { index: results.items.length > 0, follow: true },
  };
}
export default async function Page({ params }: Props) {
  const { node, definition, results, info } = await load(await pathFor(params));
  const region = catalogRegionByCode(node.regionCode);
  const parent = node.breadcrumbs.at(-2);
  return (
    <main id="content">
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          ...node.breadcrumbs.map((n) => ({
            label: n.name,
            href: countrysideHref(n.key),
          })),
        ]}
      />
      <SearchProduct
        title={node.title}
        initialDefinition={definition}
        initialPage={results}
        rural={{
          category: node.category,
          areaName: node.areaName,
          cityName: node.cityName,
        }}
      >
        <nav className="catalog-navigation" aria-label="Разделы каталога">
          <Link href={catalogHref(definition) + '&mode=map'}>На карте</Link>
          {node.children.length > 0 && (
            <a href="#places">Выбрать место или вид объекта</a>
          )}
          {parent && (
            <Link href={countrysideHref(parent.key)}>
              Вернуться в раздел «{parent.name}»
            </Link>
          )}
          <Link href={region ? regionalCatalogPath(region) : '/kupit'}>
            Все виды недвижимости
          </Link>
        </nav>
        {node.shared && (
          <p>
            В старом справочнике этому адресу соответствовали одноимённые места.
            Здесь собраны предложения с указанным названием в выбранном регионе
            и районе.
          </p>
        )}
      </SearchProduct>
      {node.children.length > 0 && (
        <nav
          id="places"
          aria-label="Места и виды объектов"
          className={styles.directory}
        >
          <h2>{node.key === '/' ? 'Регионы' : 'Места и виды объектов'}</h2>
          <ul>
            {node.children.map((n) => (
              <li key={n.key}>
                <Link href={countrysideHref(n.key)} prefetch={false}>
                  {n.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {region && (
        <p>
          <Link href={region.guidePath}>{region.guideTitle}</Link>
        </p>
      )}
    </main>
  );
}
