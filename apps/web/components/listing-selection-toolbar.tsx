'use client';

import { useId } from 'react';
import styles from './listing-selection-toolbar.module.css';

const commands = [
  {
    action: 'renew',
    label: 'Обновить дату размещения',
    resultLabel: 'Обновление даты размещения',
  },
  { action: 'archive', label: 'В архив', resultLabel: 'Перенос в архив' },
  { action: 'delete', label: 'Удалить', resultLabel: 'Удаление' },
] as const;

export type ListingSelectionAction = (typeof commands)[number]['action'];

export type ListingSelectionResult = {
  action: ListingSelectionAction;
  total: number;
  applied: number;
  items: readonly {
    id: string;
    title?: string;
    outcome: 'applied' | 'skipped';
    reason?: string;
  }[];
};

export type ListingSelectionToolbarProps = {
  visibleCount: number;
  selectedCount: number;
  visibleSelectedCount?: number;
  busy?: boolean;
  disabledReasons?: Partial<Record<ListingSelectionAction, string | undefined>>;
  result?: ListingSelectionResult | null;
  onToggleAll: (selected: boolean) => void;
  onCancel: () => void;
  onAction: (action: ListingSelectionAction) => void;
};

export function ListingSelectionToolbar({
  visibleCount,
  selectedCount,
  visibleSelectedCount = Math.min(visibleCount, selectedCount),
  busy = false,
  disabledReasons,
  result,
  onToggleAll,
  onCancel,
  onAction,
}: ListingSelectionToolbarProps) {
  const reasonId = useId();
  const allSelected = visibleCount > 0 && visibleSelectedCount === visibleCount;
  const someSelected = visibleSelectedCount > 0 && !allSelected;
  const resultCommand = commands.find(
    ({ action }) => action === result?.action,
  );

  return (
    <section className={styles.selection} aria-label="Выбор объявлений">
      {(visibleCount > 0 || selectedCount > 0) && (
        <div className={styles.bar} data-active={selectedCount > 0}>
          <div className={styles.selectionRow}>
            <label className={styles.toggleAll}>
              <input
                type="checkbox"
                checked={allSelected}
                ref={(input) => {
                  if (input) input.indeterminate = someSelected;
                }}
                disabled={busy || visibleCount === 0}
                onChange={(event) => onToggleAll(event.currentTarget.checked)}
              />
              Выбрать все показанные
            </label>
            <div className={styles.selectionSummary}>
              <span className={styles.count} role="status">
                {selectedCount > 0 && `Выбрано ${selectedCount}`}
              </span>
              {selectedCount > 0 && (
                <button
                  type="button"
                  className={styles.cancel}
                  disabled={busy}
                  onClick={onCancel}
                >
                  Отменить
                </button>
              )}
            </div>
          </div>

          {selectedCount > 0 && (
            <ul className={styles.commands} aria-label="Действия с выбранными">
              {commands.map(({ action, label }) => {
                const reason = disabledReasons?.[action];
                const unavailable = busy || Boolean(reason);
                const descriptionId = `${reasonId}-${action}`;

                return (
                  <li key={action}>
                    <button
                      type="button"
                      className={styles.command}
                      data-action={action}
                      aria-disabled={unavailable || undefined}
                      aria-describedby={reason ? descriptionId : undefined}
                      onClick={() => {
                        if (!unavailable) onAction(action);
                      }}
                    >
                      {label}
                    </button>
                    {reason && (
                      <p id={descriptionId} className={styles.reason}>
                        {reason}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className={styles.resultNotice} role="status" aria-atomic="true">
        {result && resultCommand && (
          <p>
            {resultCommand.resultLabel}.{' '}
            <strong>
              Выполнено для {result.applied} из {result.total}
            </strong>
          </p>
        )}
      </div>
      {result && result.items.length > 0 && (
        <details className={styles.resultDetails}>
          <summary>Результаты по объявлениям</summary>
          <ul>
            {result.items.map((item) => (
              <li key={item.id}>
                <span>{item.title || `Объявление ${item.id}`}</span>
                <span className={styles.outcome} data-outcome={item.outcome}>
                  {item.outcome === 'applied' ? 'Готово' : 'Пропущено'}
                </span>
                {item.reason && <p className={styles.reason}>{item.reason}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
