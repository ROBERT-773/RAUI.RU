'use client';

import { useEffect, useState } from 'react';
import styles from './listing-promotion.module.css';

export default function BonusHighlightBadge({
  until,
  className,
}: {
  until: string;
  className?: string | undefined;
}) {
  const [now, setNow] = useState(Date.now);
  const deadline = Date.parse(until);
  useEffect(() => {
    if (!(deadline > now)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(2_000_000_000, Math.max(0, deadline - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [deadline, now]);

  if (!(deadline > now)) return null;
  return (
    <span
      className={[styles.badge, className].filter(Boolean).join(' ')}
      data-bonus-highlight="true"
    >
      <span className={styles.badgeIcon} aria-hidden="true" />
      Выделено
    </span>
  );
}
