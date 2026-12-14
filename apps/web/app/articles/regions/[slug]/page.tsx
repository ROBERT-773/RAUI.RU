import { publicPageMeta } from '../../../../components/public-page-meta';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ArticleMarkup from '../../../../components/article-markup';
import Breadcrumbs from '../../../../components/breadcrumbs';
import {
  catalogRegionByCode,
  regionalCatalogPath,
} from '../../../../lib/region-catalog';
import {
  editorialDate,
  guideDate,
  housingPriceFiles,
  egrnUrl,
  findRegionGuide,
} from '../../../../lib/editorial';
import { countrysideHref } from '../../../../lib/countryside';
import { site } from '../../../../lib/server';
import styles from '../../editorial.module.css';

type Props = { params: Promise<{ slug: string }> };
async function readGuide(params: Props['params']) {
  const { slug } = await params;
  return findRegionGuide(slug) ?? notFound();
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = await readGuide(params);
  return publicPageMeta(
    {
      title: guide.title,
      description: guide.description,
      url: site + guide.path,
    },
    'article',
  );
}
const thousands = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
function formatPrice(value: number | null) {
  return value === null ? 'Нет опубликованных данных' : thousands.format(value);
}

export default async function RegionGuidePage({ params }: Props) {
  const guide = await readGuide(params);
  const region = catalogRegionByCode(guide.code)!;
  return (
    <main id="content" className={styles.section}>
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
          { label: 'Регионы', href: '/articles/regions' },
          { label: guide.name, href: guide.path },
        ]}
      />
      <article className={styles.sheet}>
        <h1>{guide.title}</h1>
        <p className={styles.meta}>
          Редакция РАУИ ·{' '}
          <time dateTime={guideDate}>{editorialDate(guideDate)}</time>
        </p>
        <p className={styles.lead}>{guide.description}</p>
        <p>{guide.advice}</p>
        <section className={styles.collection} aria-labelledby="regional-check">
          <h2 id="regional-check">{guide.readersCheck.heading}</h2>
          <p>{guide.readersCheck.body}</p>
          <ul className={styles.references}>
            {guide.readersCheck.sources.map(({ href, label }) => (
              <li key={href}>
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>
        </section>
        <section className={styles.collection}>
          <h2>С чем сравнить цену квартиры</h2>
          <p>
            <Link
              href={
                '/services/apartment-prices?regionCode=' +
                encodeURIComponent(guide.code)
              }
            >
              Узнать ориентир цены для своего дома
            </Link>
          </p>
          <table className={styles.prices}>
            <caption>
              {guide.name}. Средняя цена на конец III квартала 2026 года, тыс. ₽
              за м²
            </caption>
            <tbody>
              <tr>
                <th scope="row">Первичный рынок</th>
                <td>{formatPrice(guide.primary)}</td>
              </tr>
              <tr>
                <th scope="row">Вторичный рынок</th>
                <td>{formatPrice(guide.resale)}</td>
              </tr>
            </tbody>
          </table>
          <p>
            Источник —{' '}
            <a href={guide.source}>Росстат, раздел «Цены на рынке жилья»</a>. В
            таблицах ниже выберите лист «В целом по субъекту РФ» и столбец «Все
            типы квартир» за III квартал.
          </p>
          {guide.code === 'arkhangelsk' && (
            <p>
              Для области приведены данные без Ненецкого автономного округа.
            </p>
          )}
          {guide.code === 'tyumen' && (
            <p>
              Для области приведены данные без Ханты-Мансийского и
              Ямало-Ненецкого автономных округов.
            </p>
          )}
          <nav aria-label="Исходные таблицы Росстата" className={styles.links}>
            <a href={housingPriceFiles.primary} download>
              Первичный рынок (XLSX)
            </a>
            <a href={housingPriceFiles.resale} download>
              Вторичный рынок (XLSX)
            </a>
          </nav>
        </section>
        <section className={styles.collection}>
          <h2>Объявления в регионе</h2>
          <nav className={styles.links} aria-label="Объявления в регионе">
            <Link href={regionalCatalogPath(region, 'sale')}>
              Купить квартиру
            </Link>
            <Link href={regionalCatalogPath(region, 'long_rent')}>
              Снять надолго
            </Link>
            <Link href={countrysideHref('/' + region.slug)}>
              Дома, дачи и участки
            </Link>
            <Link href={regionalCatalogPath(region)}>Все объекты региона</Link>
          </nav>
          <p>
            Перед сделкой сверяйте сведения об объекте по его кадастровому
            номеру. <a href={egrnUrl}>Запросить сведения из ЕГРН</a>
          </p>
          <p>
            <Link href="/articles/sdelka/proverka-kvartiry">
              Как проверить квартиру перед покупкой
            </Link>
          </p>
        </section>
      </article>
      <ArticleMarkup
        title={guide.title}
        description={guide.description}
        path={guide.path}
        datePublished={guideDate}
        author={{ kind: 'Organization', name: 'Редакция РАУИ' }}
      />
    </main>
  );
}
