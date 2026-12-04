import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../components/breadcrumbs';
import { archiveArticles, editorialDate } from '../../lib/editorial';
import { site } from '../../lib/server';
import styles from './editorial.module.css';

export const metadata: Metadata = {
  title: 'Статьи о недвижимости',
  description:
    'Материалы о покупке, аренде и документах из архива портала и практические статьи по регионам.',
  alternates: { canonical: site + '/articles' },
};
export default function ArticlesPage() {
  return (
    <main id="content" className={styles.section}>
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
        ]}
      />
      <h1>Статьи о недвижимости</h1>
      <section aria-labelledby="regions-title">
        <h2 id="regions-title">Жильё в вашем регионе</h2>
        <p>
          Как выбрать район, что проверить на просмотре и с чем сравнить цену
          квартиры.
        </p>
        <nav className={styles.links} aria-label="Регион и поездка">
          <Link href="/articles/regions">Выбрать регион</Link>
          <Link href="/hotels">Где остановиться перед просмотром жилья</Link>
        </nav>
      </section>
      <section className={styles.collection} aria-labelledby="news-title">
        <h2 id="news-title">
          <Link href="/news">Новости недвижимости</Link>
        </h2>
        <p>
          Публикации об ипотеке в России и жилье в Москве с датами и ссылками на
          первоисточники.
        </p>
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
