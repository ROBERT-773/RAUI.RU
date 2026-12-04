import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import styles from './listing-publication-actions.module.css';

type Props = {
  listingId: string;
  initialEdit?: boolean;
  status: string;
  disabled: boolean;
  hasUnsavedChanges: boolean;
  onRenew: () => void;
  onPause: () => void;
  onStartEdit: () => void;
  onArchive: () => void;
};

export default function ListingPublicationActions({
  listingId,
  initialEdit = false,
  status,
  disabled,
  hasUnsavedChanges,
  onRenew,
  onPause,
  onStartEdit,
  onArchive,
}: Props) {
  const [confirmEdit, setConfirmEdit] = useState(initialEdit);
  const headingId = useId();
  const consequenceId = useId();
  const editAction = useRef<HTMLButtonElement>(null);
  if (status !== 'published' && status !== 'paused') return null;

  function showConfirmation(show: boolean) {
    setConfirmEdit(show);
    editAction.current?.focus({ preventScroll: true });
  }

  return (
    <>
      {status === 'published' && (
        <>
          <section className={styles.editPanel} aria-labelledby={headingId}>
            <h3 id={headingId}>Редактирование объявления</h3>
            <p id={consequenceId}>
              Объявление временно исчезнет из поиска. После правок отправьте его
              на модерацию, чтобы возобновить показ.
            </p>
            <div className={styles.editActions}>
              <button
                ref={editAction}
                type="button"
                className="primary"
                disabled={disabled}
                aria-describedby={consequenceId}
                onClick={
                  confirmEdit ? onStartEdit : () => showConfirmation(true)
                }
              >
                {confirmEdit
                  ? 'Приостановить и редактировать'
                  : 'Редактировать'}
              </button>
              {confirmEdit && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => showConfirmation(false)}
                >
                  Отмена
                </button>
              )}
            </div>
          </section>
          <Link href={`/listings/${listingId}`}>
            Открыть опубликованное объявление
          </Link>
          <button type="button" disabled={disabled} onClick={onRenew}>
            Обновить дату публикации
          </button>
          <p>После обновления объявление останется в каталоге ещё 30 дней.</p>
          <button type="button" disabled={disabled} onClick={onPause}>
            Приостановить
          </button>
        </>
      )}
      <button
        type="button"
        disabled={disabled || hasUnsavedChanges}
        onClick={onArchive}
      >
        В архив
      </button>
    </>
  );
}
