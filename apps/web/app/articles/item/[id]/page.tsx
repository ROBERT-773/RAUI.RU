import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ArticleMarkup from '../../../../components/article-markup';
import Breadcrumbs from '../../../../components/breadcrumbs';
import {
  findArchivedArticle,
  editorialDate,
  egrnUrl,
} from '../../../../lib/editorial';
import { site } from '../../../../lib/server';
import styles from '../../editorial.module.css';

type Props = { params: Promise<{ id: string }> };
async function readArticle(params: Props['params']) {
  const { id } = await params;
  return findArchivedArticle(id) ?? notFound();
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await readArticle(params);
  return {
    title: article.title,
    description: article.description,
    alternates: { canonical: site + article.path },
    openGraph: {
      type: 'article',
      title: article.title,
      description: article.description,
      url: site + article.path,
    },
  };
}

export default async function ArchivedPage({ params }: Props) {
  const article = await readArticle(params);
  return (
    <main id="content" className={styles.section}>
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
          { label: article.title, href: article.path },
        ]}
      />
      <article className={styles.sheet}>
        <h1>{article.title}</h1>
        <p className={styles.archiveNote}>
          Архивный материал. Создан{' '}
          <time dateTime={article.createdAt}>
            {editorialDate(article.createdAt)}
          </time>
          . Архивная копия от{' '}
          <time dateTime={article.captured}>
            {editorialDate(article.captured)}
          </time>
          . Цены, прогнозы и правила оформления в тексте относятся ко времени
          его публикации.
        </p>
        {article.author && <p className={styles.meta}>{article.author}</p>}
        <p className={styles.lead}>{article.intro}</p>
        {/* Only the checked-in, allowlisted editorial markup from the archived article body is rendered here. */}
        <div dangerouslySetInnerHTML={{ __html: article.html }} />
      </article>
      <nav className={styles.links} aria-label="Полезное к статье">
        <Link href="/articles">Все статьи</Link>
        <Link href="/articles/regions">Жильё по регионам</Link>
        <Link href="/articles/sdelka">Документы для сделки</Link>
        <a href={egrnUrl}>Сведения из ЕГРН на Госуслугах</a>
      </nav>
      <ArticleMarkup
        title={article.title}
        description={article.description}
        path={article.path}
        dateCreated={article.createdAt}
        {...(article.author
          ? { author: { kind: 'Person' as const, name: article.author } }
          : {})}
      />
    </main>
  );
}
