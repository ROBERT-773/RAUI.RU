import { useEffect, useState } from 'react';

const day = 24 * 60 * 60 * 1000;
const plural = new Intl.PluralRules('ru-RU');
const dateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function publicationDeadline(publishedAt?: string | null) {
  return publishedAt ? Date.parse(publishedAt) + 30 * day : NaN;
}

export function remainingPublicationDays(deadline: number, now: number) {
  const days = Math.min(30, Math.ceil((deadline - now) / day));
  if (days <= 0) return 'Срок публикации истёк';
  const form = plural.select(days);
  return `${days} ${form === 'one' ? 'день' : form === 'few' ? 'дня' : 'дней'} до снятия`;
}

export default function PublicationDeadline({
  publishedAt,
}: {
  publishedAt?: string | null | undefined;
}) {
  const deadline = publicationDeadline(publishedAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(deadline) || deadline <= now) return;
    const timeout = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, ((deadline - now - 1) % day) + 1),
    );
    return () => window.clearTimeout(timeout);
  }, [deadline, now]);
  if (!Number.isFinite(deadline)) return null;
  return (
    <p>
      {remainingPublicationDays(deadline, now)}
      <br />
      До{' '}
      <time dateTime={new Date(deadline).toISOString()}>
        {dateTime.format(deadline)} мск
      </time>
    </p>
  );
}
