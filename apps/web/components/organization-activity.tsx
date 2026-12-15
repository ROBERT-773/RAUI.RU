'use client';

import { useEffect, useId, useState, type CSSProperties } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/client';
import s from './organization-activity.module.css';

type Day = {
  date: string;
  views: number | null;
  reveals: number | null;
  placements: number;
};
type Activity = { daily: Day[]; retentionDays: number };
const periods = [
  { value: '1', name: 'День' },
  { value: '7', name: 'Неделя' },
  { value: '30', name: 'Месяц' },
  { value: '180', name: 'Полгода' },
  { value: '365', name: 'Год' },
  { value: 'all', name: 'Вся история' },
] as const;
type Period = (typeof periods)[number]['value'];
const metrics = [
  {
    key: 'views',
    label: 'Просмотры объявлений',
    color: 'var(--cabinet-graph)',
    dash: '',
  },
  {
    key: 'reveals',
    label: 'Открытия телефона',
    color: 'var(--cabinet-tone-clients)',
    dash: '6 4',
  },
  {
    key: 'placements',
    label: 'Размещения',
    color: 'var(--cabinet-tone-wallet)',
    dash: '2 4',
  },
  {
    key: 'expenses',
    label: 'Расходы',
    color: 'var(--cabinet-muted)',
    dash: '',
  },
  {
    key: 'profileViews',
    label: 'Просмотры профиля',
    color: 'var(--cabinet-muted)',
    dash: '',
  },
] as const;
type Metric = (typeof metrics)[number];
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function metricValue(day: Day, metric: Metric) {
  if (metric.key === 'expenses' || metric.key === 'profileViews') return null;
  return day[metric.key];
}

function MetricLabel({ metric }: { metric: Metric }) {
  return (
    <>
      {metric.key !== 'expenses' && metric.key !== 'profileViews' && (
        <svg className={s.sample} aria-hidden="true" width="18" height="10">
          <path
            d="M0 5H18"
            stroke={metric.color}
            strokeWidth="3"
            strokeDasharray={metric.dash}
          />
        </svg>
      )}
      {metric.label}
    </>
  );
}

function Chart({
  days,
  displayed,
  selectedDate,
}: {
  days: Day[];
  displayed: Metric[];
  selectedDate: string | undefined;
}) {
  const normalize = displayed.length > 1;
  const selectedTimestamp = selectedDate ? Date.parse(selectedDate) : null;
  const series = displayed
    .map((metric) => ({
      ...metric,
      peak: days.reduce(
        (max, day) => Math.max(max, metricValue(day, metric) ?? 0),
        0,
      ),
    }))
    .filter(({ peak }) => peak > 0);
  if (!series.length) return null;
  const points = days.map((day) => ({
    timestamp: Date.parse(day.date),
    raw: Object.fromEntries(
      series.map((metric) => [metric.key, metricValue(day, metric)]),
    ),
    ...Object.fromEntries(
      series.map((metric) => {
        const value = metricValue(day, metric);
        return [
          metric.key,
          normalize && value !== null ? (100 * value) / metric.peak : value,
        ];
      }),
    ),
  }));
  return (
    <div className={s.chart}>
      <ResponsiveContainer
        width="100%"
        height="100%"
        minWidth={0}
        initialDimension={{ width: 320, height: 190 }}
      >
        <LineChart
          data={points}
          accessibilityLayer
          aria-label="График показателей по дням"
          margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke="var(--line, #dce4e8)" />
          <XAxis
            dataKey="timestamp"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(value: number) => dateFormat.format(value)}
            minTickGap={22}
            tick={{ fontSize: 12, fill: 'var(--cabinet-muted)' }}
          />
          <YAxis
            width={42}
            domain={normalize ? [0, 100] : [0, 'auto']}
            tickFormatter={(value: number) =>
              normalize ? value + '%' : value.toLocaleString('ru-RU')
            }
            allowDecimals={false}
            tick={{ fontSize: 12, fill: 'var(--cabinet-muted)' }}
          />
          <Tooltip
            isAnimationActive={false}
            labelFormatter={(value) =>
              typeof value === 'number' ? fullDate.format(value) : ''
            }
            formatter={(_, name, item) => {
              const value = item.payload?.raw?.[String(item.dataKey)];
              return [
                typeof value === 'number'
                  ? value.toLocaleString('ru-RU')
                  : 'Нет данных',
                name ?? '',
              ];
            }}
            contentStyle={{
              border: '1px solid var(--cabinet-line)',
              borderRadius: 'var(--cabinet-radius-control)',
              backgroundColor: 'var(--cabinet-surface)',
              color: 'var(--cabinet-ink)',
              fontSize: '0.8125rem',
            }}
          />
          {series.map((metric) => (
            <Line
              key={metric.key}
              dataKey={metric.key}
              name={metric.label}
              stroke={metric.color}
              strokeWidth={2}
              strokeDasharray={metric.dash}
              dot={({ cx, cy, payload }) => {
                const selected = payload?.timestamp === selectedTimestamp;
                if (
                  typeof cx !== 'number' ||
                  typeof cy !== 'number' ||
                  (!selected && points.length > 14)
                )
                  return <g />;
                return (
                  <circle
                    key={payload?.timestamp}
                    cx={cx}
                    cy={cy}
                    r={selected ? 5 : 3}
                    fill={metric.color}
                    stroke={selected ? 'var(--cabinet-surface)' : metric.color}
                    strokeWidth={selected ? 2 : 1}
                    data-selected-day={selected ? selectedDate : undefined}
                  />
                );
              }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function OrganizationActivity({
  organizationId,
}: {
  organizationId: string;
}) {
  const labelId = useId();
  const [period, setPeriod] = useState<Period>('7');
  const [offset, setOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedMetric, setSelectedMetric] = useState<Metric | null>(null);
  const [detailed, setDetailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const url = `v1/organizations/${organizationId}/activity?period=${period}&offset=${offset}`;
  const [request, setRequest] = useState<{ url: string; data?: Activity }>();
  useEffect(() => {
    let active = true;
    void api<Activity>(url)
      .then((data) => {
        if (active) setRequest({ url, data });
      })
      .catch(() => {
        if (active) setRequest({ url });
      });
    return () => {
      active = false;
    };
  }, [url, retry]);

  const data = request?.url === url ? request.data : undefined;
  const loading = request?.url !== url;
  const days = data?.daily ?? [];
  const day = days.find(({ date }) => date === selectedDate) ?? days.at(-1);
  const firstDay = days[0]?.date;
  const lastDay = days.at(-1)?.date;
  const width = period === 'all' ? 0 : Number(period);
  const displayed = selectedMetric ? [selectedMetric] : [...metrics];
  const historyGap = days.some(({ views }) => views === null);
  const hasActivity = days.some((point) =>
    displayed.some((metric) => (metricValue(point, metric) ?? 0) > 0),
  );
  const totals = (metric: Metric) => {
    const recorded = days
      .map((point) => metricValue(point, metric))
      .filter((value) => value !== null);
    return recorded.length
      ? recorded
          .reduce((total, value) => total + value, 0)
          .toLocaleString('ru-RU')
      : 'Нет данных';
  };
  return (
    <section className={s.activity} aria-labelledby={labelId}>
      <div className={s.title}>
        <h3 id={labelId}>
          {detailed ? 'Отчёт по показателям' : 'Показатели кабинета'}
        </h3>
        <button type="button" onClick={() => setDetailed((value) => !value)}>
          {detailed ? 'К сводке' : 'Открыть отчёты'}
        </button>
      </div>
      <nav className={s.periods} aria-label="Период аналитики">
        {periods.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-label={option.name}
            aria-pressed={period === option.value}
            onClick={() => {
              setPeriod(option.value);
              setOffset(0);
              setSelectedDate('');
            }}
          >
            {option.name}
          </button>
        ))}
      </nav>
      <div className={s.range}>
        <button
          type="button"
          aria-label="Предыдущий период"
          disabled={!width || offset + width > 3650}
          onClick={() => {
            setOffset((value) => value + width);
            setSelectedDate('');
          }}
        >
          ‹
        </button>
        <span aria-live="polite">
          {firstDay && lastDay
            ? [
                ...(firstDay === lastDay
                  ? []
                  : [
                      (firstDay.slice(0, 4) === lastDay.slice(0, 4)
                        ? dateFormat
                        : fullDate
                      ).format(new Date(firstDay)),
                    ]),
                fullDate.format(new Date(lastDay)),
              ].join(' — ')
            : 'Период'}
        </span>
        <button
          type="button"
          aria-label="Следующий период"
          disabled={!offset}
          onClick={() => {
            setOffset((value) => Math.max(0, value - width));
            setSelectedDate('');
          }}
        >
          ›
        </button>
      </div>
      {loading && <p role="status">Загружаем показатели…</p>}
      {!loading && !data && (
        <p role="alert">
          Не удалось загрузить показатели.{' '}
          <button
            type="button"
            onClick={() => {
              setRequest(undefined);
              setRetry((value) => value + 1);
            }}
          >
            Повторить
          </button>
        </p>
      )}
      {data && (
        <>
          <div className={s.metrics}>
            {metrics.map((metric) => (
              <button
                key={metric.key}
                type="button"
                aria-pressed={!detailed && selectedMetric?.key === metric.key}
                style={{ '--series': metric.color } as CSSProperties}
                disabled={detailed}
                onClick={() =>
                  setSelectedMetric((value) =>
                    value?.key === metric.key ? null : metric,
                  )
                }
              >
                <span>
                  <MetricLabel metric={metric} />
                </span>{' '}
                <strong>{totals(metric)}</strong>
              </button>
            ))}
          </div>
          <details className={s.help}>
            <summary>Как читать показатели</summary>
            <p>
              Просмотры учитывают открытия объявлений, в том числе повторные.
              Открытия телефона показывают, сколько раз люди раскрывали номер.
              Звонки здесь не учитываются.
            </p>
            <p>
              Размещения учитывают публикации объявлений, включая повторные. Дни
              отсчитываются по UTC.
            </p>
            <p>
              Ноль означает, что за день событий не было. «Нет данных» означает,
              что сведений за этот период нет.
            </p>
          </details>
          {historyGap && (
            <p className={s.note}>
              Просмотры и открытия телефона доступны за сегодня и предыдущие{' '}
              {data.retentionDays} дней. Суммы учитывают только доступные даты.
            </p>
          )}
          {day && (
            <label className={s.date}>
              День
              <select
                value={day.date}
                onChange={(event) => setSelectedDate(event.target.value)}
              >
                {days.map(({ date }) => (
                  <option key={date} value={date}>
                    {fullDate.format(new Date(date))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {detailed ? (
            metrics.map((metric) => (
              <section
                key={metric.key}
                className={s.graph}
                aria-label={metric.label}
              >
                <h4 style={{ color: metric.color }}>{metric.label}</h4>
                <Chart
                  days={days}
                  displayed={[metric]}
                  selectedDate={day?.date}
                />
                <p>
                  {day
                    ? (metricValue(day, metric)?.toLocaleString('ru-RU') ??
                      'Нет данных за выбранный день')
                    : 'История пока недоступна'}
                </p>
              </section>
            ))
          ) : (
            <section className={s.graph} aria-label="График показателей">
              <div className={s.title}>
                <h4>{selectedMetric?.label ?? 'Все показатели'}</h4>
                {selectedMetric && (
                  <button type="button" onClick={() => setSelectedMetric(null)}>
                    Все показатели
                  </button>
                )}
              </div>
              {!selectedMetric && hasActivity && (
                <p className={s.note}>
                  Для каждой линии 100% — её максимум за период. Выберите
                  показатель, чтобы увидеть его в числах.
                </p>
              )}
              {hasActivity ? (
                <Chart
                  days={days}
                  displayed={displayed}
                  selectedDate={day?.date}
                />
              ) : (
                <p>
                  {days.length &&
                  displayed.some((metric) => totals(metric) !== 'Нет данных')
                    ? 'За этот период активности пока нет.'
                    : 'История за этот период недоступна.'}
                </p>
              )}
              {day && (
                <dl className={s.dayValues}>
                  {displayed.map((metric) => (
                    <div key={metric.key}>
                      <dt>
                        <MetricLabel metric={metric} />
                      </dt>
                      <dd>
                        {metricValue(day, metric)?.toLocaleString('ru-RU') ??
                          'Нет данных'}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}
          {!!days.length && (
            <details>
              <summary>Данные по дням</summary>
              <div
                className={s.tableWrap}
                role="region"
                aria-label="Таблица показателей"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Дата</th>
                      {metrics.map((metric) => (
                        <th key={metric.key} scope="col">
                          {metric.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((point) => (
                      <tr key={point.date}>
                        <th scope="row">
                          <time dateTime={point.date}>
                            {dateFormat.format(new Date(point.date))}
                          </time>
                        </th>
                        {metrics.map((metric) => (
                          <td key={metric.key}>
                            {metricValue(point, metric)?.toLocaleString(
                              'ru-RU',
                            ) ?? 'Нет данных'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
