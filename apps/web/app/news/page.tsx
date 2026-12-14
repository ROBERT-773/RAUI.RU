import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../components/breadcrumbs';
import { newsSources, readHousingNews } from '../../lib/housing-news';
import { site } from '../../lib/server';
import styles from './news.module.css';

type Props = { searchParams: Promise<{ source?: string | string[] }> };
const title = 'Журнал РАУИ';
const description =
  'Новости об ипотеке в России и жилье в Москве с датами и ссылками на первоисточники.';
const info = { title, description, url: site + '/news' };
const date = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeZone: 'Europe/Moscow',
});
const updated = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});
export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const filtered = (await searchParams).source !== undefined;
  return {
    ...publicPageMeta(info),
    ...(filtered && { robots: { index: false, follow: true } }),
  };
}

export default async function NewsPage({ searchParams }: Props) {
  const [query, feed] = await Promise.all([searchParams, readHousingNews()]);
  const selected = newsSources.find((source) => source.id === query.source);
  const items = selected
    ? feed.items.filter((item) => item.source === selected.id)
    : feed.items;
  const providers = selected ? [selected] : newsSources;
  return (
    <main
      id="content"
      className={styles.page}
      itemScope
      itemID={info.url}
      itemType="https://schema.org/CollectionPage"
    >
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: title, href: '/news' },
        ]}
      />
      <h1 itemProp="name">{title}</h1>
      <p itemProp="description">{description}</p>
      <nav aria-label="Выбрать ленту" className={styles.filters}>
        <Link href="/news" aria-current={selected ? undefined : 'page'}>
          Все новости
        </Link>
        {newsSources.map((source) => (
          <Link
            key={source.id}
            href={'/news?source=' + source.id}
            aria-current={selected?.id === source.id ? 'page' : undefined}
          >
            {source.scope}
          </Link>
        ))}
      </nav>
      {items.length ? (
        <ol
          className={styles.news}
          itemProp="mainEntity"
          itemScope
          itemType="https://schema.org/ItemList"
          aria-label="Публикации"
        >
          {items.map((story, index) => {
            const source = newsSources.find((s) => s.id === story.source)!;
            return (
              <li
                key={story.url}
                itemProp="itemListElement"
                itemScope
                itemType="https://schema.org/ListItem"
              >
                <meta itemProp="position" content={String(index + 1)} />
                <div className={styles.byline}>
                  <time dateTime={story.published}>
                    {date.format(new Date(story.published))}
                  </time>
                  <span>{source.name}</span>
                </div>
                <h2>
                  <a itemProp="url" href={story.url}>
                    <span itemProp="name">{story.title}</span>
                  </a>
                </h2>
                {source.credit && (
                  <a className={styles.credit} href={source.href}>
                    {source.credit}
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p role="status">
          Свежих публикаций пока нет. Последние сообщения можно посмотреть у
          источников ниже.
        </p>
      )}
      <section aria-labelledby="publishers" className={styles.sources}>
        <h2 id="publishers">Источники</h2>
        <ul>
          {providers.map((source) => {
            const checkedAt = feed.checked[source.id];
            return (
              <li key={source.id}>
                <a href={source.href}>{source.name}</a>
                {checkedAt && (
                  <span>
                    Обновлено{' '}
                    <time dateTime={checkedAt}>
                      {updated.format(new Date(checkedAt))} мск
                    </time>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <nav className={styles.related} aria-label="По теме">
        <Link href="/articles">Статьи о недвижимости</Link>
        <Link href="/articles/regions">Жильё по регионам</Link>
      </nav>
    </main>
  );
}
