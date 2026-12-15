import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './listing-field-card.module.css';

type CardProps = {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  enabled?: boolean;
};

export function RequiredCard({
  icon: Icon,
  title,
  enabled = true,
  children,
}: CardProps) {
  if (!enabled) return <>{children}</>;
  return (
    <div className={styles.main} data-required-card="">
      <div className={styles.heading}>
        <Icon size={18} aria-hidden="true" />
        <strong>{title}</strong>
        <span className={styles.star} aria-label="Обязательно">
          *
        </span>
      </div>
      {children}
    </div>
  );
}

export function ExtraCard({
  icon: Icon,
  title,
  children,
  enabled = true,
  answers,
  error,
}: CardProps & {
  answers: unknown[];
  error?: boolean;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (error && panel.current) panel.current.open = true;
  }, [error]);
  if (!enabled) return <>{children}</>;
  const filled = answers.filter(
    (v) => v != null && String(v).trim() !== '',
  ).length;
  return (
    <details
      className={styles.extra}
      data-card={title}
      ref={panel}
      onInvalidCapture={(event) => {
        event.currentTarget.open = true;
      }}
    >
      <summary>
        <Icon size={18} aria-hidden="true" />
        <span>{title}</span>
        <small
          aria-label={'Заполнено ' + filled + ' из ' + answers.length}
          data-filled={filled > 0}
        >
          {filled}/{answers.length}
        </small>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}
