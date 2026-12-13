import {
  Archive,
  CalendarPlus,
  ExternalLink,
  Pause,
  PencilLine,
  RussianRuble,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useId, useState } from 'react';
import { ListingRowMenu } from './listing-row-actions';
import styles from './listing-publication-actions.module.css';

type Props = {
  listingId: string;
  status: string;
  disabled: boolean;
  hasUnsavedChanges: boolean;
  refreshAction?: ReactNode;
  priceAction?: (onClose: () => void) => ReactNode;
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
  refreshAction,
  onRenew,
  onPause,
  onStartEdit,
  onArchive,
}: Props) {
  const [editingPrice, setEditingPrice] = useState(false);
  const id = useId();
  if (status !== 'published' && status !== 'paused') return null;
  const published = status === 'published';
  return (
    <section
      className={styles.editPanel}
      aria-label={
        published
          ? 'Редактирование объявления'
          : 'Действия с приостановленным объявлением'
      }
    >
      <div
        className={styles.stateActions}
        role="group"
        aria-label="Управление публикацией"
      >
        {published && (
          <button
            type="button"
            className={styles.edit}
            disabled={disabled}
            onClick={onStartEdit}
          >
            <PencilLine size={17} aria-hidden="true" /> Редактировать
          </button>
        )}
        <ListingRowMenu name="Управление публикацией" triggerId={id}>
          <div className={styles.options}>
            {published && (
              <>
                <Link
                  href={`/listings/${listingId}`}
                  aria-label="Открыть опубликованное объявление"
                >
                  <ExternalLink size={18} aria-hidden="true" />
                  Открыть в каталоге
                </Link>
                {priceAction && (
                  <button
                    type="button"
                    disabled={disabled || editingPrice}
                    onClick={() => setEditingPrice(true)}
                  >
                    <RussianRuble size={18} aria-hidden="true" /> Изменить цену
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onRenew}
                  title="После обновления объявление останется в каталоге ещё 30 дней."
                >
                  <CalendarPlus size={18} aria-hidden="true" />
                  Обновить дату публикации
                </button>
                <button type="button" disabled={disabled} onClick={onPause}>
                  <Pause size={18} aria-hidden="true" /> Приостановить
                </button>
              </>
            )}
            {refreshAction}
            <button
              type="button"
              aria-label="Перенести в архив"
              disabled={disabled || hasUnsavedChanges}
              onClick={onArchive}
            >
              <Archive size={18} aria-hidden="true" /> В архив
            </button>
          </div>
        </ListingRowMenu>
      </div>
      {published &&
        editingPrice &&
        priceAction?.(() => {
          setEditingPrice(false);
          document.getElementById(id)?.focus();
        })}
    </section>
  );
}
