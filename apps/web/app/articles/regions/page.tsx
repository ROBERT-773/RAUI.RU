import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../../components/breadcrumbs';
import { districts, regionGuides } from '../../../lib/editorial';
import { site } from '../../../lib/server';
import styles from '../editorial.module.css';

export const metadata: Metadata = {
  title: 'Статьи о жилье по регионам России',
  description:
    'Выберите свой регион, чтобы прочитать о местных маршрутах, просмотрах жилья и ценах по данным Росстата.',
  alternates: { canonical: site + '/articles/regions' },
};

export default function RegionDirectory() {
  return (
    <main id="content" className={styles.section}>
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
