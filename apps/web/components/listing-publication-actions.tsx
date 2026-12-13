import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import styles from './listing-publication-actions.module.css';

type Props = {
  listingId: string;
  status: string;
  disabled: boolean;
  hasUnsavedChanges: boolean;
  priceAction?: ReactNode;
  onRenew: () => void;
  onPause: () => void;
  onStartEdit: () => void;
  onArchive: () => void;
};

export default function ListingPublicationActions({
  listingId,
  status,
  disabled,
  hasUnsavedChanges,
  priceAction,
  onRenew,
  onPause,
  onStartEdit,
  onArchive,
}: Props) {
  const headingId = useId();
  if (status !== 'published' && status !== 'paused') return null;

  return (
    <>
      {status === 'published' && (
        <>
          <section className={styles.editPanel} aria-labelledby={headingId}>
            <h3 id={headingId}>Редактирование объявления</h3>
            {priceAction && (
              <div className={styles.priceAction}>{priceAction}</div>
            )}
            <div className={styles.editActions}>
              <button
                type="button"
                className="primary"
                disabled={disabled}
                onClick={onStartEdit}
              >
                Редактировать
              </button>
            </div>
          </section>
          <Link href={`/listings/${listingId}`}>
            Открыть опубликованное объявление
          </Link>
          <button type="button" disabled={disabled} onClick={onRenew}>
            Обновить дату публикации
          </button>
          <p>После обновления объявление останется в каталоге ещё 30 дней.</p>
        </>
      )}
      <div
        className={styles.stateActions}
        role="group"
        aria-label="Управление публикацией"
      >
        {status === 'published' && (
          <button
            type="button"
            className={styles.pauseAction}
            disabled={disabled}
            onClick={onPause}
          >
            Приостановить
          </button>
        )}
        <button
          type="button"
          className={styles.archiveAction}
          disabled={disabled || hasUnsavedChanges}
          onClick={onArchive}
        >
          Перенести в архив
        </button>
      </div>
    </>
  );
}
