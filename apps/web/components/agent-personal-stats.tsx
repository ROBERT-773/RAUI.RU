'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import s from './partner-desk.module.css';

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
  statuses: Record<keyof typeof statuses, number>;
};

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
  return (
    <section aria-label="Личная статистика">
      <h2>Личная статистика</h2>
      {data ? (
        <>
          <p>
            Просмотры и запросы телефона за последние {data.windowDays} дней.
          </p>
          <dl className={s.statGrid}>
            {(
              [
                ['Мои объекты', data.listings],
                ['Просмотры', data.views],
                ['Запросы телефона', data.reveals],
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
