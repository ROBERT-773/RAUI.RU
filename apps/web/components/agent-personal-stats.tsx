'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import type { ActivityPoint } from './agent-activity-chart';
import chartStyles from './agent-activity-chart.module.css';
import s from './partner-desk.module.css';

const AgentActivityChart = dynamic(() => import('./agent-activity-chart'), {
  ssr: false,
  loading: () => <div className={chartStyles.plot} aria-hidden="true" />,
});

const statuses = {
  draft: 'Черновики',
  processing: 'В обработке',
  moderation: 'На модерации',
  published: 'Опубликованы',
  paused: 'Сняты с публикации',
  archived: 'В архиве',
  sold: 'Проданы',
  rented: 'Сданы',
  rejected: 'Отклонены',
} as const;

type Stats = {
  windowDays: number;
  listings: number;
  views: number;
  reveals: number;
  leads?: number;
  daily?: Array<Omit<ActivityPoint, 'label'>>;
  statuses: Record<keyof typeof statuses, number>;
};

function displayActivity(daily: Stats['daily'], windowDays: number) {
  if (
    !Array.isArray(daily) ||
    daily.length !== windowDays ||
    daily.some(
      (day, index) =>
        !day ||
        typeof day.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
        (index > 0 && day.date <= (daily[index - 1]?.date ?? '')) ||
        [day.views, day.reveals, day.leads].some(
          (count) => !Number.isSafeInteger(count) || count < 0,
        ),
    )
  )
    return null;

  return daily.map((day) => {
    const count = day.publishedListings;
    return {
      ...day,
      label: `${day.date.slice(8)}.${day.date.slice(5, 7)}`,
      ...(count !== undefined && {
        publishedListings:
          count !== null && Number.isSafeInteger(count) && count >= 0
            ? count
            : null,
      }),
    };
  });
}

function DailyActivity({ points }: { points: ActivityPoint[] }) {
  const hasActivity = points.some(({ views, reveals, leads }) =>
    Boolean(views || reveals || leads),
  );
  const hasInventory = points.some(
    ({ publishedListings }) => publishedListings != null,
  );
  const hasHistoryGaps = points.some(
    ({ publishedListings }) => publishedListings == null,
  );

  return (
    <div className={chartStyles.activity}>
      <h3>Активность по дням</h3>
      {hasActivity ? (
        <AgentActivityChart points={points} />
      ) : (
        <p>За этот период активности пока нет.</p>
      )}
      {hasInventory && (
        <div className={chartStyles.inventory}>
          <h3>Активные объявления по дням</h3>
          <p>На конец дня. За сегодня — на текущий момент.</p>
          <AgentActivityChart points={points} inventory />
          {hasHistoryGaps && (
            <p>Пропуски означают, что история за этот день недоступна.</p>
          )}
        </div>
      )}
      {(hasActivity || hasInventory) && (
        <details className={chartStyles.values}>
          <summary>Показатели по датам</summary>
          <table aria-label="Активность по датам">
            <thead>
              <tr>
                <th scope="col">Дата</th>
                <th scope="col">Просмотры</th>
                <th scope="col">Запросы телефона</th>
                <th scope="col">Новые заявки</th>
                {hasInventory && <th scope="col">Активные объявления</th>}
              </tr>
            </thead>
            <tbody>
              {points.map(
                ({ date, label, views, reveals, leads, publishedListings }) => (
                  <tr key={date}>
                    <th scope="row">
                      <time dateTime={date}>{label}</time>
                    </th>
                    <td>{views.toLocaleString('ru-RU')}</td>
                    <td>{reveals.toLocaleString('ru-RU')}</td>
                    <td>{leads.toLocaleString('ru-RU')}</td>
                    {hasInventory && (
                      <td>
                        {publishedListings?.toLocaleString('ru-RU') ??
                          'Нет данных'}
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

export default function AgentPersonalStats({
  detailed = false,
}: {
  detailed?: boolean;
}) {
  const [data, setData] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api<Stats>('v1/listings/personal-stats')
      .then((result) => {
        if (!live) return;
        const counts = [
          result?.listings,
          result?.views,
          result?.reveals,
          ...Object.keys(statuses).map(
            (key) => result?.statuses?.[key as keyof typeof statuses],
          ),
        ];
        if (
          result?.windowDays !== 14 ||
          counts.some((n) => !Number.isSafeInteger(n) || n < 0)
        )
          throw Error('Invalid personal statistics');
        setData(result);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const points =
    data && detailed && displayActivity(data.daily, data.windowDays);
  const leads = data?.leads;
  const hasLeads =
    leads !== undefined && Number.isSafeInteger(leads) && leads >= 0;

  return (
    <section className={chartStyles.report} aria-label="Личная статистика">
      <h2>Личная статистика</h2>
      {data ? (
        <>
          <p>
            {hasLeads ? 'Активность' : 'Просмотры и запросы телефона'} за
            последние {data.windowDays} дней.
          </p>
          <dl className={s.statGrid}>
            {(
              [
                ['Мои объекты', data.listings],
                ['Просмотры', data.views],
                ['Запросы телефона', data.reveals],
                ...(hasLeads ? [['Новые заявки', leads] as const] : []),
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value.toLocaleString('ru-RU')}</dd>
              </div>
            ))}
          </dl>
          {detailed ? (
            <>
              {points && <DailyActivity points={points} />}
              <h3>Объекты по статусам</h3>
              <dl className={s.statusRows}>
                {Object.entries(statuses).map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {data.statuses[
                        key as keyof typeof statuses
                      ].toLocaleString('ru-RU')}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <>
              <dl className={s.overviewStatuses}>
                {(
                  [
                    ['published', 'Активные'],
                    ['draft', 'Черновики'],
                    ['moderation', 'На модерации'],
                    ['archived', 'В архиве'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{data.statuses[key].toLocaleString('ru-RU')}</dd>
                  </div>
                ))}
              </dl>
              <Link href="/account?section=analytics">
                Все статусы в аналитике
              </Link>
            </>
          )}
        </>
      ) : failed ? (
        <>
          <p role="alert">Не удалось загрузить личную статистику.</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Повторить загрузку
          </button>
        </>
      ) : (
        <p role="status">Загружаем личную статистику…</p>
      )}
      <p>
        <Link href="/account/listings">Перейти к объектам</Link>
      </p>
    </section>
  );
}
