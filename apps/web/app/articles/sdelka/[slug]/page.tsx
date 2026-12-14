import { publicPageMeta } from '../../../../components/public-page-meta';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ArticleMarkup from '../../../../components/article-markup';
import Breadcrumbs from '../../../../components/breadcrumbs';
import {
  dealGuideDate,
  dealGuideHub,
  dealGuidePath,
  dealSource,
  findDealGuide,
} from '../../../../lib/deal-guides';
import { editorialDate } from '../../../../lib/editorial';
import { site } from '../../../../lib/server';
import styles from '../../editorial.module.css';

type Props = { params: Promise<{ slug: string }> };
async function readGuide(params: Props['params']) {
  const { slug } = await params;
  return findDealGuide(slug) ?? notFound();
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = await readGuide(params);
  return publicPageMeta(
    {
      title: guide.title,
      description: guide.summary,
      url: site + dealGuidePath(guide),
    },
    'article',
  );
}

export default async function DealGuidePage({ params }: Props) {
  const guide = await readGuide(params);
  const path = dealGuidePath(guide);
  const publishedAt = guide.publishedAt ?? dealGuideDate;
  return (
    <main id="content" className={styles.section}>
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
          { label: 'Документы для сделки', href: dealGuideHub },
          { label: guide.title, href: path },
        ]}
      />
      <article className={styles.sheet}>
        <h1>{guide.title}</h1>
        <p className={styles.meta}>
          Редакция РАУИ ·{' '}
          <time dateTime={publishedAt}>{editorialDate(publishedAt)}</time>
        </p>
        <p className={styles.lead}>{guide.summary}</p>
        {guide.form && (
          <p>
            <a
              className={styles.download}
              href={'/documents/deals/' + guide.form.file}
              download
            >
              {guide.form.label}
            </a>
          </p>
        )}
        {guide.sections.map((section) => (
          <section key={section.heading} className={styles.collection}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.sources && (
              <ul className={styles.references}>
                {section.sources.map((id) => {
                  const source = dealSource(id);
                  return (
                    <li key={id}>
                      <a href={source.href}>{source.label}</a>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </article>
      <nav className={styles.links} aria-label="По теме">
        {guide.related
          .map(findDealGuide)
          .filter((item) => item !== undefined)
          .map((item) => (
            <Link key={item.slug} href={dealGuidePath(item)}>
              {item.title}
            </Link>
          ))}
      </nav>
      <ArticleMarkup
        title={guide.title}
        description={guide.summary}
        path={path}
        datePublished={publishedAt}
        author={{ kind: 'Organization', name: 'Редакция РАУИ' }}
      />
    </main>
  );
}
