import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../../components/breadcrumbs';
import { districts, regionGuides } from '../../../lib/editorial';
import { site } from '../../../lib/server';
import styles from '../editorial.module.css';

const info = {
  title: 'Статьи о жилье по регионам России',
  description:
    'Выберите свой регион, чтобы прочитать о местных маршрутах, просмотрах жилья и ценах по данным Росстата.',
  url: site + '/articles/regions',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function RegionDirectory() {
  return (
    <main id="content" className={styles.section}>
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
          { label: 'Регионы', href: '/articles/regions' },
        ]}
      />
      <h1>Жильё по регионам</h1>
      {districts.map((district) => (
        <section className={styles.collection} key={district.code}>
          <h2>{district.name}</h2>
          <ul className={styles.regions}>
            {regionGuides
              .filter((guide) => guide.district === district.code)
              .map((guide) => (
                <li key={guide.code}>
                  <Link prefetch={false} href={guide.path}>
                    {guide.name}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
