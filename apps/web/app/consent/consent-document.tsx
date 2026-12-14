import Link from 'next/link';
import { PageBreadcrumbs } from '../../components/breadcrumbs';
import type { ReactNode } from 'react';
import styles from '../legal.module.css';

const versionDate = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

export default function ConsentDocument({
  title,
  version,
  children,
}: {
  title: string;
  version: string;
  children: ReactNode;
}) {
  return (
    <main id="content" className={styles.document}>
      <PageBreadcrumbs
        title={title}
        parents={[{ label: 'Политика конфиденциальности', href: '/privacy' }]}
      />
      <h1>{title}</h1>
      <p className={styles.date}>
        Редакция от{' '}
        <time dateTime={version}>
          {versionDate.format(new Date(`${version}T00:00:00Z`))}
        </time>
      </p>
      <h2>Оператор персональных данных</h2>
      <p>
        ООО «РАУИ», ИНН 5008060441, ОГРН 1125047019833. Почтовый адрес: 141707,
        Московская область, г. Долгопрудный, просп. Пацаева, д. 7, корп. 1, офис
        2.
      </p>
      {children}
      <p>
        <Link href="/support?write=1&topic=other">
          Направить запрос о персональных данных
        </Link>
      </p>
    </main>
  );
}
