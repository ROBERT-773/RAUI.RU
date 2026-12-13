'use client';

import { type ReactNode, useEffect, useId, useState } from 'react';
import { api, ApiError } from '../lib/client';
import ListingActivityChart, {
  type ListingActivityMetric,
  type ListingActivityPoint,
} from './listing-activity-chart';
import chartStyles from './listing-activity-chart.module.css';
import styles from './listing-activity.module.css';

type ActivityResponse = {
  schemaVersion: number;
  windowDays: number;
  period?: { startDate: string; endDate: string };
  daily: { day: string; views: number; contact_reveals: number }[];
  totals: {
    views: number;
    contactReveals: number;
    favorites: number;
    leads: number;
    messages: number;
  };
};

const dayMs = 86_400_000;
const number = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function dateOnly(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) {
    return null;
  }
  const date = value.slice(0, 10);
  const time = Date.parse(date + 'T00:00:00.000Z');
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === date
    ? { date, time }
    : null;
}

function dailyPoints(report: ActivityResponse): ListingActivityPoint[] | null {
  const start = dateOnly(report.period?.startDate);
  const end = dateOnly(report.period?.endDate);
  if (
    !start ||
    !end ||
    end.time - start.time !== (report.windowDays - 1) * dayMs
  ) {
    return null;
  }
  const observed = new Map<string, ListingActivityPoint>();
  for (const point of report.daily) {
    const date = dateOnly(point?.day);
    if (
      !date ||
      date.time < start.time ||
      date.time > end.time ||
      observed.has(date.date) ||
      !isCount(point.views) ||
      !isCount(point.contact_reveals)
    ) {
      return null;
    }
    observed.set(date.date, {
      day: date.date,
      views: point.views,
      contactReveals: point.contact_reveals,
    });
  }
  const points = Array.from({ length: report.windowDays }, (_, index) => {
    const day = new Date(start.time + index * dayMs).toISOString().slice(0, 10);
    return observed.get(day) ?? { day, views: 0, contactReveals: 0 };
  });
  return points.reduce((sum, point) => sum + point.views, 0) ===
    report.totals.views &&
    points.reduce((sum, point) => sum + point.contactReveals, 0) ===
      report.totals.contactReveals
    ? points
    : null;
}

function DisplayActivity({ report }: { report: ActivityResponse }) {
  const [period, setPeriod] = useState<7 | 14>(14);
  const [metric, setMetric] = useState<ListingActivityMetric>('both');
  const allPoints = dailyPoints(report);
  const points = allPoints?.slice(-period);
  const first = points?.[0];
  const last = points?.at(-1);
  const views = points
    ? points.reduce((sum, point) => sum + point.views, 0)
    : report.totals.views;
  const contacts = points
    ? points.reduce((sum, point) => sum + point.contactReveals, 0)
    : report.totals.contactReveals;
  const contactRatio = views > 0 ? percent.format(contacts / views) : null;
  return (
    <>
      <div className={styles.period} data-activity-period>
        {points ? (
          <div
            className={styles.periodOptions}
            role="group"
            aria-label="Период статистики"
          >
            {([7, 14] as const).map((days) => (
              <button
                type="button"
                key={days}
                aria-pressed={period === days}
                onClick={() => setPeriod(days)}
              >
                {days} дней
              </button>
            ))}
          </div>
        ) : (
          <p>За последние 14 дней</p>
        )}
        {first && last && (
          <p>
            <time dateTime={first.day}>
              {shortDate.format(new Date(first.day))}
            </time>
            {' – '}
            <time dateTime={last.day}>
              {shortDate.format(new Date(last.day))}
            </time>
            {' (UTC)'}
          </p>
        )}
      </div>
      <dl
        className={styles.totals}
        data-activity-totals
        aria-label="Итого за выбранный период"
        aria-live="polite"
        aria-atomic="true"
      >
        <div data-stat="views">
          <dt>Просмотры</dt>
          <dd>{number.format(views)}</dd>
        </div>
        <div data-stat="contacts">
          <dt>Открытия телефона</dt>
          <dd>{number.format(contacts)}</dd>
          {contactRatio && (
            <dd className={styles.ratio}>{contactRatio} от числа просмотров</dd>
          )}
        </div>
      </dl>
      {points && (
        <ListingActivityChart
          points={points}
          metric={metric}
          onMetricChange={setMetric}
        />
      )}
      <dl
        className={styles.other}
        data-activity-other
        aria-label="Избранное и обращения"
      >
        <div data-stat="favorites">
          <dt>В избранном сейчас</dt>
          <dd>{number.format(report.totals.favorites)}</dd>
        </div>
        <div data-stat="leads">
          <dt>Обращения за всё время</dt>
          <dd>{number.format(report.totals.leads)}</dd>
        </div>
        <div data-stat="messages">
          <dt>Сообщения от клиентов за всё время</dt>
          <dd>{number.format(report.totals.messages)}</dd>
        </div>
      </dl>
    </>
  );
}

export function ListingActivityContent({ listingId }: { listingId: string }) {
  const [report, setReport] = useState<ActivityResponse | null>(null);
  const [state, setState] = useState<'loading' | 'unavailable' | 'error'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<ActivityResponse>(
      'v1/analytics/listings/' + encodeURIComponent(listingId),
    )
      .then((result) => {
        if (!active) return;
        if (
          result?.schemaVersion !== 1 ||
          result.windowDays !== 14 ||
          !Array.isArray(result.daily) ||
          !result.totals ||
          [
            result.totals.views,
            result.totals.contactReveals,
            result.totals.favorites,
            result.totals.leads,
            result.totals.messages,
          ].some((value) => !isCount(value))
        ) {
          setState('error');
          return;
        }
        setReport(result);
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setState(
          failure instanceof ApiError &&
            [401, 403, 404].includes(failure.status)
            ? 'unavailable'
            : 'error',
        );
      });
    return () => {
      active = false;
    };
  }, [attempt, listingId]);

  if (report) return <DisplayActivity report={report} />;
  if (state === 'unavailable')
    return (
      <p role="status">
        Статистика доступна автору объявления с действующим доступом.
      </p>
    );
  if (state === 'error')
    return (
      <>
        <p role="alert">Не удалось загрузить статистику.</p>
        <button
          type="button"
          className={styles.retry}
          onClick={() => {
            setState('loading');
            setAttempt((value) => value + 1);
          }}
        >
          Повторить загрузку
        </button>
      </>
    );
  return <p role="status">Загружаем статистику…</p>;
}

export default function ListingActivity({
  listingId,
  initiallyOpen = false,
  summary,
}: {
  listingId: string;
  initiallyOpen?: boolean;
  summary?: ReactNode;
}) {
  const [visibility, setVisibility] = useState<{
    listingId: string;
    open: boolean;
  }>();
  const open =
    visibility?.listingId === listingId ? visibility.open : initiallyOpen;
  const id = useId();
  return (
    <section
      className={styles.activity + ' ' + chartStyles.palette}
      aria-labelledby={id + '-toggle'}
    >
      <div className={styles.summary}>
        {summary}
        <h3>
          <button
            type="button"
            id={id + '-toggle'}
            className={styles.toggle}
            data-listing-activity-toggle
            aria-expanded={open}
            aria-controls={id + '-panel'}
            onClick={() => setVisibility({ listingId, open: !open })}
          >
            Статистика объявления
          </button>
        </h3>
      </div>
      <div id={id + '-panel'} className={styles.panel} hidden={!open}>
        {open && (
          <ListingActivityContent key={listingId} listingId={listingId} />
        )}
      </div>
    </section>
  );
}
