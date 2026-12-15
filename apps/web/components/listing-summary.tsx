'use client';

import { Button } from '@raui/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import styles from './listing-summary.module.css';

const labels = { total: 'Всего', sale: 'Продажа', rent: 'Аренда' } as const;
type Metric = keyof typeof labels;
type Counts = Record<Metric, number>;
const metrics: Metric[] = ['total', 'sale', 'rent'];
const number = new Intl.NumberFormat('ru-RU');
const groups = [
  { key: 'active', status: 'published', title: 'Активные' },
  { key: 'needsAction', status: 'needs_action', title: 'Ждут действий' },
  { key: 'drafts', status: 'draft', title: 'Черновики' },
  { key: 'removed', status: 'paused', title: 'Снятые' },
  { key: 'archived', status: 'archived', title: 'Архив' },
] as const;
type Summary = Counts & Record<(typeof groups)[number]['key'], number>;
export const cabinetStatusFilter = (status: unknown) =>
  groups.some((group) => group.status === status) ? 'status=' + status : '';

export default function ListingSummary({
  filters = '',
  disabled = false,
  revision = 0,
  onFilter,
}: {
  filters?: string;
  disabled?: boolean;
  revision?: number | string;
  onFilter?: (filters: string) => void;
}) {
  const [counts, setCounts] = useState<Summary | 'loading' | 'error'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);
  const inList = Boolean(onFilter);
  const selectedStatus = new URLSearchParams(filters).get('status');
  useEffect(() => {
    let active = true;
    api<Summary>(
      'v1/listings/summary' +
        (selectedStatus ? '?status=' + encodeURIComponent(selectedStatus) : ''),
    )
      .then((result) => {
        if (!active) return;
        const valid = metrics.every(
          (key) => Number.isSafeInteger(result?.[key]) && result[key] >= 0,
        );
        const hasGroups = groups.every(
          ({ key }) =>
            (key === 'needsAction' && result?.[key] == null) ||
            (Number.isSafeInteger(result?.[key]) && result[key] >= 0),
        );
        setCounts(valid && (!inList || hasGroups) ? result : 'error');
      })
      .catch(() => {
        if (active) setCounts('error');
      });
    return () => {
      active = false;
    };
  }, [attempt, inList, revision, selectedStatus]);
  useEffect(() => {
    if (inList) return;
    const refresh = () => setAttempt((value) => value + 1);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, [inList]);

  return (
    <section
      className={inList ? styles.inList : `panel ${styles.summary}`}
      aria-label={inList ? 'Объявления по статусу' : 'Мои объявления'}
    >
      {!inList && (
        <h2>
          <Link href="/account/listings">Мои объявления</Link>
        </h2>
      )}
      <div className={styles.groups}>
        {groups.map(({ key, status, title }) => {
          const filter = cabinetStatusFilter(status);
          const count = typeof counts === 'object' ? counts[key] : undefined;
          const label =
            count == null ? title : title + ' ' + number.format(count);
          const content = (
            <>
              <span>{title}</span>
              <strong>
                {count == null ? 'Нет данных' : number.format(count)}
              </strong>
            </>
          );
          return onFilter ? (
            <button
              type="button"
              key={key}
              disabled={disabled}
              aria-label={label}
              aria-pressed={
                new URLSearchParams(filters).get('status') === status
              }
              onClick={() => {
                const params = new URLSearchParams(filters);
                if (params.get('status') === status) params.delete('status');
                else params.set('status', status);
                onFilter(params.toString());
              }}
            >
              {content}
            </button>
          ) : (
            <Link
              key={key}
              href={'/account/listings?' + filter}
              aria-label={label}
            >
              {content}
            </Link>
          );
        })}
      </div>
      {onFilter && (
        <div className={styles.groups} aria-label="Тип сделки">
          {(['total', 'rent', 'sale'] as const).map((key) => {
            const value = key === 'total' ? '' : key;
            const params = new URLSearchParams(filters);
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                aria-pressed={(params.get('deal') ?? '') === value}
                onClick={() => {
                  if (value) params.set('deal', value);
                  else params.delete('deal');
                  onFilter(params.toString());
                }}
              >
                {key === 'total' ? 'Все' : labels[key]}{' '}
                {typeof counts === 'object' && (
                  <strong>{number.format(counts[key])}</strong>
                )}
              </button>
            );
          })}
        </div>
      )}
      {counts === 'loading' ? (
        <p role="status">Загрузка счётчиков…</p>
      ) : counts === 'error' ? (
        <>
          <p role={inList ? 'status' : 'alert'}>
            Не удалось загрузить счётчики объявлений.
          </p>
          <Button
            onClick={() => {
              setCounts('loading');
              setAttempt((value) => value + 1);
            }}
          >
            Повторить загрузку
          </Button>
        </>
      ) : (
        !inList && (
          <>
            <dl className={styles.metrics}>
              {metrics.map((key) => (
                <div key={key}>
                  <dt>{labels[key]}</dt>
                  <dd>{number.format(counts[key])}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.note}>
              Все статусы, включая черновики и архив.
            </p>
          </>
        )
      )}
    </section>
  );
}
