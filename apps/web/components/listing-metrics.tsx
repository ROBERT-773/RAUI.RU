'use client';
import { useListingMark } from './use-listing-mark';
import type { ListingMetrics as Counts } from '@raui/types/product';
import styles from './listing-metrics.module.css';

const metrics = [
  {
    key: 'views',
    label: 'Просмотры объявления за 14 дней',
    path: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  },
  {
    key: 'favorites',
    label: 'Сейчас в избранном у пользователей',
    path: 'M12 20 3.9 12a5.2 5.2 0 0 1 7.4-7.3l.7.7.7-.7a5.2 5.2 0 0 1 7.4 7.3z',
  },
  {
    key: 'contactReveals',
    label: 'Открытия номера за 14 дней',
    path: 'M5 3h4l2 5-3 2c1.5 3 3 4.5 6 6l2-3 5 2v4c0 1-1 2-2 2C10 20 4 14 3 5c0-1 1-2 2-2z',
  },
] as const;

export default function ListingMetrics({
  counts,
  id,
}: {
  counts: Counts;
  id: string;
}) {
  const { ownerMetrics } = useListingMark(id);
  const values = {
    views: counts.views,
    favorites: ownerMetrics?.favorites,
    contactReveals: ownerMetrics?.contactReveals,
  };
  return (
    <div className={styles.row} role="group" aria-label="Статистика объявления">
      {metrics.map(({ key, label, path }) =>
        values[key] === undefined ? null : (
          <details className={styles.item} data-tip={label} key={key}>
            <summary aria-label={label + ': ' + values[key]}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              >
                <path d={path} />
              </svg>
              <span>
                {key === 'views' ? 'Просмотры: ' : ''}
                {values[key].toLocaleString('ru-RU')}
              </span>
            </summary>
            <span className={styles.tip}>{label}</span>
          </details>
        ),
      )}
    </div>
  );
}
