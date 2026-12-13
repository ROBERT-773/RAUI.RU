import { useState } from 'react';
import { api } from '../lib/client';

type PublicInventory = {
  id: string;
  kind: 'agent' | 'agency';
  listingCount: number;
};

export default function AgencyPublicInventory({
  profileId,
}: {
  profileId: string;
}) {
  const [count, setCount] = useState<number | 'idle' | 'loading' | 'error'>(
    'idle',
  );

  async function load() {
    if (count === 'loading') return;
    setCount('loading');
    try {
      const result = await api<PublicInventory>(
        'v1/search/professionals/' + encodeURIComponent(profileId),
      );
      if (
        result.id === profileId &&
        result.kind === 'agency' &&
        Number.isSafeInteger(result.listingCount) &&
        result.listingCount >= 0
      ) {
        setCount(result.listingCount);
      } else {
        setCount('error');
      }
    } catch {
      setCount('error');
    }
  }

  return (
    <section aria-label="Объявления агентства в каталоге">
      <button
        type="button"
        onClick={() => void load()}
        disabled={count === 'loading'}
      >
        {count === 'error'
          ? 'Повторить загрузку статистики'
          : typeof count === 'number'
            ? 'Обновить число объявлений'
            : 'Показать число объявлений'}
      </button>
      {count === 'loading' && <p role="status">Загружаем число объявлений…</p>}
      {count === 'error' && (
        <p role="alert">Не удалось загрузить число объявлений агентства.</p>
      )}
      {typeof count === 'number' && (
        <p role="status">
          Объявлений агентства в каталоге сейчас —{' '}
          {count.toLocaleString('ru-RU')}.
        </p>
      )}
    </section>
  );
}
