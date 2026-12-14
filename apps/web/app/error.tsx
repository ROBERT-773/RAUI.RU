'use client';
import { usePathname } from 'next/navigation';
import { PageBreadcrumbs } from '../components/breadcrumbs';

export default function ErrorPage({ reset }: { reset: () => void }) {
  const path = usePathname();
  return (
    <main id="content">
      {path !== '/' && !/^\/(account|admin)(\/|$)/.test(path) && (
        <PageBreadcrumbs title="Ошибка загрузки" />
      )}
      <h1>Не удалось загрузить страницу</h1>
      <p role="alert">Попробуйте ещё раз.</p>
      <button onClick={reset}>Повторить</button>
    </main>
  );
}
