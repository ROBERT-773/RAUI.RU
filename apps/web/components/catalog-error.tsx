'use client';
import Link from 'next/link';
import { PageBreadcrumbs } from './breadcrumbs';

export default function CatalogError({ reset }: { reset: () => void }) {
  return (
    <main id="content">
      <PageBreadcrumbs title="Каталог недвижимости" />
      <h1>Не удалось загрузить объявления</h1>
      <div className="actions">
        <button type="button" onClick={reset}>
          Попробовать снова
        </button>
        <Link href="/search">Расширенный поиск</Link>
      </div>
    </main>
  );
}
