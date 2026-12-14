import { useId, useState } from 'react';
import { Check, ChevronDown, CircleDashed, ListChecks } from 'lucide-react';
import styles from './listing-checklist.module.css';

export type ListingSection = {
  key: string;
  label: string;
  hint?: string | undefined;
  disabled?: boolean | undefined;
};

export default function ListingChecklist({
  sections,
  current,
  disabled,
  onSelect,
  heading,
  initiallyExpanded = false,
  compact = false,
  hideCount = false,
}: {
  sections: ListingSection[];
  current: string;
  disabled: boolean;
  onSelect: (key: string) => void;
  heading?: string;
  initiallyExpanded?: boolean;
  compact?: boolean;
  hideCount?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const listId = useId();
  const complete = sections.filter(({ hint }) => !hint).length;
  const checklistHeading =
    heading ??
    (sections.length > 0 && complete === sections.length
      ? 'Все обязательные поля заполнены'
      : 'Что осталось заполнить');
  return (
    <nav
      className={
        compact ? `${styles.checklist} ${styles.compact}` : styles.checklist
      }
      aria-label="Разделы объявления"
      data-condensed={hideCount || undefined}
    >
      <div className={styles.desktopHeading}>{checklistHeading}</div>
      <button
        type="button"
        className={styles.mobileHeading}
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(!expanded)}
      >
        {hideCount ? (
          <>
            <ListChecks size={17} aria-hidden="true" />
            Разделы
          </>
        ) : compact && !heading ? (
          <>
            Заполнено {complete} из {sections.length} разделов
          </>
        ) : (
          <>
            {checklistHeading}{' '}
            <span>
              {complete}/{sections.length}
            </span>
          </>
        )}
        <ChevronDown size={16} className={styles.chevron} aria-hidden="true" />
      </button>
      <ol id={listId} data-expanded={expanded}>
        {sections.map(({ key, label, hint, disabled: unavailable }, index) => (
          <li key={key}>
            <button
              type="button"
              className={styles.step}
              data-ready={!hint}
              aria-current={key === current ? 'step' : undefined}
              disabled={disabled || unavailable}
              onClick={() => {
                setExpanded(false);
                onSelect(key);
              }}
            >
              <span className={styles.mark} aria-hidden="true">
                {hideCount ? (
                  hint ? (
                    <CircleDashed size={16} />
                  ) : (
                    <Check size={16} />
                  )
                ) : hint ? (
                  index + 1
                ) : (
                  '✓'
                )}
              </span>
              <span>
                <strong>{label}</strong>
                <small>{hint || 'Готово'}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
