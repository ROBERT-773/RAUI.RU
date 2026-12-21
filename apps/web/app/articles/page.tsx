import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../components/breadcrumbs';
import { dealGuidePath, dealGuides, dealSource } from '../../lib/deal-guides';
import { archiveArticles, editorialDate } from '../../lib/editorial';
import { site } from '../../lib/server';
import styles from './editorial.module.css';

const info = {
  title: 'Статьи о недвижимости',
  description:
    'Материалы о покупке, аренде и документах из архива портала и практические статьи по регионам.',
  url: site + '/articles',
};
export const metadata: Metadata = publicPageMeta(info);

const propertyChecks = dealGuides.filter((guide) => guide.group === 'checks');
const propertyResources = ['gisHousing', 'cadastreMap', 'newBuildProjects'].map(
  dealSource,
);

export default async function ArticlesPage() {
  return (
    <main id="content" className={styles.section}>
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
        ]}
      />
      <h1>Статьи о недвижимости</h1>
      <section className={styles.collection} aria-labelledby="property-checks">
        <h2 id="property-checks">Как проверить недвижимость</h2>
        <ul className={styles.cards}>
          {propertyChecks.map((guide) => (
            <li key={guide.slug}>
              <Link href={dealGuidePath(guide)} className={styles.guideLink}>
                {guide.title}
              </Link>
              <p>{guide.summary}</p>
            </li>
          ))}
        </ul>
        <nav className={styles.links} aria-label="Карты и реестры недвижимости">
          {propertyResources.map(({ href, label }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
      </section>
      <section aria-labelledby="regions-title">
        <h2 id="regions-title">Жильё в вашем регионе</h2>
        <p>
          Как выбрать район, что проверить на просмотре и с чем сравнить цену
          квартиры.
        </p>
        <nav className={styles.links} aria-label="Регионы и цены на квартиры">
          <Link href="/articles/regions">Выбрать регион</Link>
          <Link href="/services/apartment-prices">
            Узнать ориентир цены квартиры
          </Link>
        </nav>
      </section>
      <section className={styles.collection} aria-labelledby="deal-documents">
        <h2 id="deal-documents">
          <Link href="/articles/sdelka">Документы для сделки</Link>
        </h2>
        <p>
          Как проверить продавца и квартиру, оформить переход права, записать
          состояние вещей и передать ключи.
        </p>
      </section>
      <section className={styles.collection} aria-labelledby="archive-title">
        <h2 id="archive-title">Архив статей</h2>
        <ul className={styles.cards}>
          {[...archiveArticles].reverse().map((article) => (
            <li key={article.id}>
              <Link prefetch={false} href={article.path}>
                {article.title}
              </Link>
              <p className={styles.archiveExcerpt}>{article.description}</p>
              <time className={styles.meta} dateTime={article.createdAt}>
                {editorialDate(article.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
