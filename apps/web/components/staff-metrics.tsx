'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { StaffOverviewDto } from '@raui/types/core';
import { api, ApiError } from '../lib/client';
import styles from './staff-metrics.module.css';

const number = new Intl.NumberFormat('ru-RU');
const stamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const date = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function Metric({
  label,
  value,
  href,
  previous,
}: {
  label: string;
  value: number | string;
  href?: string;
  previous?: number | null | undefined;
}) {
  const change =
    typeof value === 'number' && typeof previous === 'number'
      ? value - previous
      : 0;
  return (
    <div>
      <dt>{href ? <Link href={href}>{label}</Link> : label}</dt>
      <dd>{typeof value === 'number' ? number.format(value) : value}</dd>
      {change !== 0 && (
        <dd
          className={`${styles.change} ${change > 0 ? styles.down : styles.up}`}
        >
          {change > 0 ? '+' : '−'}
          {number.format(Math.abs(change))} с прошлого обновления
        </dd>
      )}
    </div>
  );
}

function DailyMetric({
  label,
  current,
  prior,
}: {
  label: string;
  current: number;
  prior: number | null;
}) {
  if (prior === null) return <Metric label={label} value={current} />;
  const change = current - prior;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{number.format(current)}</dd>
      <dd
        className={`${styles.change} ${change > 0 ? styles.up : change < 0 ? styles.down : ''}`}
      >
        {change === 0
          ? 'Без изменений'
          : `${change > 0 ? 'Рост' : 'Снижение'} на ${number.format(Math.abs(change))}`}
      </dd>
    </div>
  );
}

function Administration({ metrics }: { metrics: StaffOverviewDto }) {
  const data = metrics.administration!;
  const total = data.sections.reduce(
    (sum, item) => ({
      sale: sum.sale + item.sale,
      longRent: sum.longRent + item.longRent,
      shortRent: sum.shortRent + item.shortRent,
      published: sum.published + item.published,
    }),
    { sale: 0, longRent: 0, shortRent: 0, published: 0 },
  );
  return (
    <>
      <h3>Объявления в базе</h3>
      <dl className={styles.grid}>
        <Metric
          label="Всего во всех статусах"
          value={total.sale + total.longRent + total.shortRent}
        />
        <Metric label="В статусе «Опубликовано»" value={total.published} />
        <Metric label="Продажа" value={total.sale} />
        <Metric label="Длительная аренда" value={total.longRent} />
        <Metric label="Посуточная аренда" value={total.shortRent} />
      </dl>
      <details className={styles.details}>
        <summary>Объявления по категориям</summary>
        <div
          className={styles.scroll}
          tabIndex={0}
          role="region"
          aria-label="Объявления по категориям"
        >
          <table>
            <caption>Количество объявлений во всех статусах</caption>
            <thead>
              <tr>
                <th scope="col">Категория</th>
                <th scope="col">Продажа</th>
                <th scope="col">Длительная аренда</th>
                <th scope="col">Посуточная аренда</th>
                <th scope="col">Всего</th>
              </tr>
            </thead>
            <tbody>
              {data.sections.map((item) => (
                <tr key={item.categoryCode}>
                  <th scope="row">{item.category}</th>
                  {[
                    item.sale,
                    item.longRent,
                    item.shortRent,
                    item.sale + item.longRent + item.shortRent,
                  ].map((value, index) => (
                    <td key={index}>{number.format(value)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <h3>Активность сегодня</h3>
      <p>С полуночи по Москве. Изменение рассчитано к тому же времени вчера.</p>
      <dl className={styles.grid}>
        <DailyMetric
          label="Новые аккаунты"
          current={data.newAccounts.today}
          prior={data.newAccounts.previousToSameTime}
        />
        <DailyMetric
          label="Новые объявления"
          current={data.newListings.today}
          prior={data.newListings.previousToSameTime}
        />
        <DailyMetric
          label="Новые браузеры с согласием"
          current={data.newBrowsers.today}
          prior={data.newBrowsers.previousToSameTime}
        />
      </dl>
      <p className={styles.note}>
        Учитывается первый визит браузера в раздел со статистикой после согласия
        посетителя. После очистки данных браузер может учитываться повторно.
        Начало учёта — {stamp.format(new Date(data.newBrowsers.since))} МСК.
        {data.newBrowsers.previousToSameTime === null &&
          ' Для сравнения с предыдущим днём пока недостаточно данных.'}
      </p>
      <details className={styles.details}>
        <summary>Новые посетители по данным Яндекс Метрики</summary>
        <p>
          {date.format(new Date(metrics.yesterday))} по сравнению с{' '}
          {date.format(new Date(metrics.previous))}, московское время.
        </p>
        <dl className={styles.grid}>
          {data.visitors.status === 'available' ? (
            <DailyMetric
              label="Новые посетители"
              current={data.visitors.counts.yesterday}
              prior={data.visitors.counts.previous}
            />
          ) : (
            <Metric
              label="Новые посетители"
              value={
                data.visitors.status === 'unconfigured'
                  ? 'Отчёт не подключён'
                  : 'Отчёт временно недоступен'
              }
            />
          )}
        </dl>
        <p className={styles.note}>
          Яндекс Метрика учитывает первый визит в разделы со счётчиком у
          посетителей, разрешивших статистику.
        </p>
      </details>
      <details className={styles.details}>
        <summary>Доставка уведомлений и SMS</summary>
        <dl className={styles.grid}>
          <Metric
            label="Уведомления в очереди доставки"
            value={data.notificationsWaiting}
          />
          <Metric
            label="Доставки с исчерпанными попытками"
            value={data.notificationsFailed}
          />
        </dl>
        <h3>SMS для входа и подтверждения основного номера</h3>
        <p>
          Шлюз{' '}
          {
            {
              available: 'настроен',
              disabled: 'выключен',
              unconfigured: 'не настроен',
            }[data.sms.gateway]
          }
          . Запросы за {date.format(new Date(metrics.yesterday))} (МСК).
        </p>
        <dl className={styles.grid}>
          <Metric label="Приняты шлюзом" value={data.sms.accepted} />
          <Metric label="Отправка недоступна" value={data.sms.unavailable} />
          <Metric label="Результат неизвестен" value={data.sms.unknown} />
          <Metric label="Ожидают отправки" value={data.sms.pending} />
        </dl>
      </details>
    </>
  );
}

export default function StaffMetrics() {
  const [snapshot, setSnapshot] = useState<{
    current: StaffOverviewDto;
    previous: StaffOverviewDto | undefined;
  }>();
  const metrics = snapshot?.current;
  const previous = snapshot?.previous;
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let sequence = 0;
    async function load() {
      if (document.visibilityState === 'hidden') return;
      const current = ++sequence;
      try {
        const updated = await api<StaffOverviewDto>('v1/admin/overview');
        if (sequence !== current) return;
        setSnapshot((last) => ({ current: updated, previous: last?.current }));
        setError('');
      } catch (failure) {
        if (sequence !== current) return;
        if (
          failure instanceof ApiError &&
          [401, 403, 428].includes(failure.status)
        ) {
          setSnapshot(undefined);
          setError('Доступ к сводке закрыт. Проверьте служебный вход и права.');
        } else setError('Не удалось загрузить сводку.');
      }
    }
    void load();
    const timer = window.setInterval(load, 60000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      sequence++;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [attempt]);
  function refresh() {
    setAttempt((value) => value + 1);
  }
  return (
    <section className={styles.panel} aria-labelledby="staff-metrics-heading">
      <header>
        <h2 id="staff-metrics-heading">Сводка портала</h2>
        <button type="button" onClick={refresh} disabled={!metrics && !error}>
          Обновить сводку
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!metrics && !error && <p role="status">Загружаем показатели…</p>}
      {metrics && (
        <>
          <p className={styles.note}>
            Данные на{' '}
            <time dateTime={metrics.asOf}>
              {stamp.format(new Date(metrics.asOf))} МСК
            </time>
          </p>
          <h3>Рабочие очереди</h3>
          <dl className={styles.grid}>
            {metrics.moderation && (
              <>
                <Metric
                  label="Объявления на проверке"
                  value={metrics.moderation.listings}
                  previous={previous?.moderation?.listings}
                  href="/admin/moderation"
                />
                <Metric
                  label="Отзывы на проверке"
                  value={metrics.moderation.reviews}
                  previous={previous?.moderation?.reviews}
                  href="/admin/moderation#professional-reviews"
                />
              </>
            )}
            {metrics.registrationsPending !== null && (
              <Metric
                label="Регистрации на проверке"
                value={metrics.registrationsPending}
                previous={previous?.registrationsPending}
                href="/admin/registration-approvals"
              />
            )}
            {metrics.administration && (
              <>
                <Metric
                  label="Обращения без ответа"
                  value={metrics.administration.unansweredSupport}
                  previous={previous?.administration?.unansweredSupport}
                  href="/admin/support"
                />
                <Metric
                  label="Мои непрочитанные уведомления поддержки"
                  value={metrics.administration.unreadSupport}
                  previous={previous?.administration?.unreadSupport}
                  href="/account?tab=notifications"
                />
              </>
            )}
          </dl>
          {metrics.administration && <Administration metrics={metrics} />}
        </>
      )}
    </section>
  );
}
