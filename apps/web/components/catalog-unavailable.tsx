'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { PageBreadcrumbs } from './breadcrumbs';

export default function CatalogUnavailable({
  title,
  listing = false,
}: {
  title: string;
  listing?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [retried, setRetried] = useState(false);

  const item = listing ? 'объявление' : 'объявления';

  function retry() {
    if (pending) return;
    // A short error page can anchor the viewport to the footer when results expand.
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
    startTransition(() => {
      setRetried(true);
      router.refresh();
    });
  }

  return (
    <main id="content">
      <PageBreadcrumbs title={title} />
      <h1>{title}</h1>
      <p role="status">
        {pending
          ? `Загружаем ${item}…`
          : retried
            ? `Снова не удалось загрузить ${item}. Попробуйте чуть позже.`
            : listing
              ? 'Объявление временно недоступно. Попробуйте загрузить его ещё раз.'
              : 'Поиск временно недоступен. Попробуйте загрузить объявления ещё раз.'}
      </p>
      <button
        type="button"
        className="primary"
        aria-disabled={pending}
        aria-busy={pending}
        onClick={retry}
      >
        Повторить
      </button>
    </main>
  );
}
