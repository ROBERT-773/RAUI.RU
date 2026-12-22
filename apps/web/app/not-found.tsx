import Link from 'next/link';
import { PageBreadcrumbs } from '../components/breadcrumbs';

export default function NotFound() {
  return (
    <main id="content" className="not-found-page">
      <PageBreadcrumbs title="Страница не найдена" />
      <h1>Страница не найдена</h1>
      <p>Проверьте адрес или найдите нужный раздел на карте сайта.</p>
      <div className="actions">
        <Link href="/search">Найти недвижимость</Link>
        <Link href="/sitemap">Карта сайта</Link>
      </div>
    </main>
  );
}
