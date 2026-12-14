import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '../../../components/breadcrumbs';
import {
  dealGuideGroups,
  dealGuideHub,
  dealGuidePath,
  dealGuides,
} from '../../../lib/deal-guides';
import { site } from '../../../lib/server';
import styles from '../editorial.module.css';

const info = {
  title: 'Проверка недвижимости и документы для сделки',
  description:
    'Как проверить дом, участок, новостройку, квартиру и доверенность. Инструкции, официальные реестры и бланки для покупки или найма жилья.',
  url: site + dealGuideHub,
};
export const metadata: Metadata = publicPageMeta(info);

export default async function DealGuidesPage() {
  return (
    <main id="content" className={styles.section}>
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Статьи', href: '/articles' },
          { label: 'Документы для сделки', href: dealGuideHub },
        ]}
      />
      <h1>Проверка недвижимости и документы для сделки</h1>
      {dealGuideGroups.map((group) => (
        <section
          className={styles.collection}
          key={group.code}
          aria-labelledby={group.code}
        >
          <h2 id={group.code}>{group.label}</h2>
          <ul className={styles.cards}>
            {dealGuides
              .filter((guide) => guide.group === group.code)
              .map((guide) => (
                <li key={guide.slug}>
                  <Link href={dealGuidePath(guide)}>{guide.title}</Link>
                  <p>{guide.summary}</p>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
