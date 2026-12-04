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

export const metadata: Metadata = {
  title: 'Проверка недвижимости и документы для сделки',
  description:
    'Как проверить дом, участок, новостройку, квартиру и доверенность. Инструкции, официальные реестры и бланки для покупки или найма жилья.',
  alternates: { canonical: site + dealGuideHub },
};

export default function DealGuidesPage() {
  return (
    <main id="content" className={styles.section}>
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
