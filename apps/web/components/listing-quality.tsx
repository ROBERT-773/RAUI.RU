'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/client';
import styles from './listing-quality.module.css';

type Item = {
  id: string;
  listingId: string;
  title: string;
  address: string;
  employee: string;
  sellerId: string;
  reason: string;
  resolvedAt: string;
  target: string | null;
  status: string;
};
type Cursor = { afterId: string; afterTime: string };
type Report = {
  asOf: string;
  checks: number;
  approved: number;
  corrections: number;
  total: number;
  groups: { value: string; label: string; count: number }[];
  items: Item[];
  next: Cursor | null;
};
const dates = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeZone: 'Europe/Moscow',
});
const sections = new Set([
  'photos',
  'description',
  'property',
  'price',
  'contacts',
]);
function editorUrl(row: Item) {
  const query = new URLSearchParams({ listing: row.listingId, edit: '1' });
  if (row.target && sections.has(row.target)) query.set('section', row.target);
  return '/account/listings?' + query;
}
export function qualityCsv(items: Item[]) {
  function cell(text: string) {
    const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const fields = [
    [
      'Дата проверки (UTC)',
      'ID объявления',
      'Адрес',
      'Объявление',
      'Сотрудник',
      'Причина',
      'Ссылка',
    ],
    ...items.map((row) => [
      row.resolvedAt,
      row.listingId,
      row.address,
      row.title,
      row.employee,
      row.reason,
      new URL(editorUrl(row), window.location.origin).href,
    ]),
  ];
  return '\uFEFF' + fields.map((row) => row.map(cell).join(';')).join('\r\n');
}
function read(query: string, asOf?: string, next?: Cursor) {
  const params = new URLSearchParams(query);
  if (asOf) params.set('asOf', asOf);
  if (next) {
    params.set('afterId', next.afterId);
    params.set('afterTime', next.afterTime);
  }
  return api<Report>('v1/account/listing-quality?' + params);
}

type Quota = {
  applies: boolean;
  remaining: number | null;
  monthly?: { remaining: number; resetsAt: string } | null;
};
export default function ListingQuality({
  organization,
  quota,
}: { organization?: string; quota?: Quota | null } = {}) {
  const [period, setPeriod] = useState('30'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [group, setGroup] = useState('reason'),
    [value, setValue] = useState('');
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; report: Report }>();
  const [failed, setFailed] = useState('');
  const [action, setAction] = useState(''),
    [actionError, setActionError] = useState('');
  const activeRequest = useRef<AbortController | null>(null);
  const params = new URLSearchParams({ group });
  const custom = period === 'custom';
  const datesValid =
    !custom ||
    Boolean(
      from &&
      to &&
      from <= to &&
      Date.parse(to) - Date.parse(from) <= 366 * 86400000,
    );
  if (custom) {
    params.set('from', from);
    params.set('to', to);
  } else params.set('days', period);
  if (value) params.set('value', value);
  if (organization) params.set('organization', organization);
  const query = params.toString(),
    key = query + '|' + revision;
  const report = loaded?.key === key ? loaded.report : undefined;
  useEffect(() => {
    const controller = new AbortController();
    activeRequest.current = controller;
    if (datesValid)
      read(query)
        .then((result) => {
          if (!controller.signal.aborted) setLoaded({ key, report: result });
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(key);
        });
    return () => controller.abort();
  }, [datesValid, key, query]);
  function changeFilter() {
    setAction('');
    setActionError('');
  }
  async function more(download: boolean) {
    if (!report || action) return;
    const signal = activeRequest.current?.signal;
    setAction(download ? 'export' : 'more');
    setActionError('');
    try {
      let rows = [...report.items],
        cursor = report.next;
      while (cursor) {
        const page = await read(query, report.asOf, cursor);
        if (signal?.aborted) return;
        rows = rows.concat(page.items);
        cursor = page.next;
        if (!download) break;
      }
      if (download) {
        const url = URL.createObjectURL(
          new Blob([qualityCsv(rows)], { type: 'text/csv;charset=utf-8' }),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'История отклонений РАУИ.csv';
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else
        setLoaded({ key, report: { ...report, items: rows, next: cursor } });
    } catch {
      if (!signal?.aborted)
        setActionError('Не удалось получить историю. Повторите действие.');
    } finally {
      if (!signal?.aborted) setAction('');
    }
  }
  return (
    <section aria-labelledby="quality-title" className={styles.quality}>
      <h2 id="quality-title">Качество объявлений</h2>
      <div className={styles.filters}>
        <label>
          Период
          <select
            value={period}
            onChange={(e) => {
              changeFilter();
              setValue('');
              setPeriod(e.target.value);
            }}
          >
            <option value="30">За 30 дней</option>
            <option value="60">За 60 дней</option>
            <option value="90">За 90 дней</option>
            <option value="custom">Выбрать даты</option>
          </select>
        </label>
        {custom && (
          <>
            <label>
              С{' '}
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => {
                  changeFilter();
                  setFrom(e.target.value);
                }}
              />
            </label>
            <label>
              По{' '}
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => {
                  changeFilter();
                  setTo(e.target.value);
                }}
              />
            </label>
          </>
        )}
        <label>
          Группировать
          <select
            value={group}
            onChange={(e) => {
              changeFilter();
              setValue('');
              setGroup(e.target.value);
            }}
          >
            <option value="reason">По причине</option>
            <option value="employee">По сотруднику</option>
          </select>
        </label>
      </div>
      {!datesValid ? (
        <p role="status">Выберите начало и конец периода в пределах года.</p>
      ) : !report ? (
        failed === key ? (
          <p role="alert">
            История недоступна.{' '}
            <button type="button" onClick={() => setRevision(revision + 1)}>
              Повторить
            </button>
          </p>
        ) : (
          <p role="status">Загружаем результаты проверок…</p>
        )
      ) : (
        <>
          <dl className={styles.metrics}>
            <div>
              <dt>Сейчас требуют исправления</dt>
              <dd>{report.corrections}</dd>
            </div>
            <div>
              <dt>Проверок за период</dt>
              <dd>{report.checks}</dd>
            </div>
            <div>
              <dt>Одобрено за период</dt>
              <dd>{report.approved}</dd>
            </div>
          </dl>
          {report.corrections > 0 && (
            <Link
              href={{
                pathname: '/account/listings',
                query: {
                  status: 'rejected',
                  ...(organization && { agency: organization }),
                },
              }}
            >
              Посмотреть отклонённые объявления
            </Link>
          )}
          {quota && (
            <details>
              <summary>Ограничения размещения</summary>
              {quota.applies &&
                quota.remaining === 0 &&
                quota.monthly?.remaining !== 0 && (
                  <p>
                    Все места для активных объектов заняты. Чтобы освободить
                    место,{' '}
                    <Link href="/account/listings?status=published">
                      откройте опубликованные объявления
                    </Link>{' '}
                    и приостановите одно из них.
                  </p>
                )}
              {quota.applies && quota.monthly?.remaining === 0 && (
                <p>
                  Месячный лимит исчерпан. Новые размещения будут доступны{' '}
                  {dates.format(new Date(quota.monthly.resetsAt))}.
                </p>
              )}
              {(!quota.applies ||
                (quota.remaining !== 0 && quota.monthly?.remaining !== 0)) && (
                <p>Лимит размещений позволяет подать новое объявление.</p>
              )}
            </details>
          )}
          <h3>История отклонений</h3>
          {(report.groups?.length > 0 || value) && (
            <label>
              {group === 'employee' ? 'Сотрудник' : 'Причина'}
              <select
                value={value}
                onChange={(e) => {
                  changeFilter();
                  setValue(e.target.value);
                }}
              >
                <option value="">Все</option>
                {report.groups.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label} ({g.count})
                  </option>
                ))}
              </select>
            </label>
          )}
          {!report.checks ? (
            <p>За выбранный период проверенных объявлений нет.</p>
          ) : !report.items.length ? (
            <p>За выбранный период отклонений по этим условиям нет.</p>
          ) : (
            <>
              <p>
                Решений об отклонении — {report.total}.{' '}
                <button
                  type="button"
                  disabled={Boolean(action)}
                  onClick={() => void more(true)}
                >
                  {action === 'export' ? 'Готовим файл…' : 'Скачать CSV'}
                </button>
              </p>
              <ul className={styles.rows}>
                {report.items.map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>
                        {row.address || row.title || 'Объявление'}
                      </strong>
                      <small>
                        {dates.format(new Date(row.resolvedAt))} ·{' '}
                        {row.employee}
                      </small>
                    </div>
                    <p>{row.reason}</p>
                    <Link href={editorUrl(row)}>
                      {row.status === 'rejected'
                        ? 'Исправить'
                        : 'Открыть объявление'}
                    </Link>
                  </li>
                ))}
              </ul>
              {report.next && (
                <button
                  type="button"
                  disabled={Boolean(action)}
                  onClick={() => void more(false)}
                >
                  Показать ещё
                </button>
              )}
            </>
          )}
          {actionError && <p role="alert">{actionError}</p>}
        </>
      )}
    </section>
  );
}
