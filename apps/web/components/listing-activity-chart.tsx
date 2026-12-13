import {
  createContext,
  lazy,
  Suspense,
  useContext,
  type CSSProperties,
} from 'react';
import styles from './listing-activity-chart.module.css';

export type ListingActivityPoint = {
  day: string;
  views: number;
  contactReveals: number;
};

export type ListingActivityMetric = 'both' | 'views' | 'contactReveals';

const metrics = [
  {
    key: 'views',
    label: 'Просмотры',
    empty: 'За этот период просмотров не было.',
  },
  {
    key: 'contactReveals',
    label: 'Открытия телефона',
    empty: 'За этот период телефон не открывали.',
  },
] as const;
const metricOptions = [{ key: 'both', label: 'Оба' }, ...metrics] as const;

const number = new Intl.NumberFormat('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});
const fullDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export const InteractiveListingActivity = createContext(false);

export type ActivityPlotProps = {
  days: (ListingActivityPoint & { date: Date; label: string })[];
  series: readonly (typeof metrics)[number][];
  highest: number;
};

function StaticPlot({ days, series, highest }: ActivityPlotProps) {
  return (
    <div className={styles.plot} data-activity-plot="css">
      {days.map((point) => (
        <div
          key={point.day}
          className={styles.column}
          data-day={point.day}
          title={[
            point.label,
            ...series.map(
              ({ key, label }) => `${label}: ${number.format(point[key])}`,
            ),
          ].join(' · ')}
        >
          {series.map(({ key }) => (
            <div
              key={key}
              className={styles.bar}
              data-metric={key}
              style={
                {
                  '--bar-height': (100 * point[key]) / highest + '%',
                } as CSSProperties
              }
            />
          ))}
        </div>
      ))}
    </div>
  );
}

const InteractivePlot = lazy(() =>
  import('./listing-activity-plot').catch(() => ({ default: StaticPlot })),
);

export default function ListingActivityChart({
  points,
  metric,
  onMetricChange,
}: {
  points: readonly ListingActivityPoint[];
  metric: ListingActivityMetric;
  onMetricChange: (metric: ListingActivityMetric) => void;
}) {
  const selected = metric === 'views' ? metrics[0] : metrics[1];
  const series = metric === 'both' ? metrics : [selected];
  const days = points.map((point) => {
    const date = new Date(point.day + 'T00:00:00Z');
    return { ...point, date, label: fullDate.format(date) };
  });
  const highest = days.reduce(
    (max, point) => Math.max(max, ...series.map(({ key }) => point[key])),
    0,
  );
  const last = days.length - 1;
  const interactive = useContext(InteractiveListingActivity);
  const plot = { days, series, highest };
  const fallback = <StaticPlot {...plot} />;

  return (
    <div className={styles.activity} data-metric={metric}>
      <div
        className={styles.metrics}
        role="group"
        aria-label="Показатель графика"
      >
        {metricOptions.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            data-metric={key}
            aria-label={key === 'both' ? 'Оба показателя' : undefined}
            aria-pressed={metric === key}
            onClick={() => onMetricChange(key)}
          >
            <span>{label}</span>
          </button>
        ))}
      </div>

      {days.length === 0 || highest === 0 ? (
        <p className={styles.empty} role="status">
          {days.length === 0
            ? 'За этот период нет данных по дням.'
            : metric === 'both'
              ? 'За этот период просмотров и открытий телефона не было.'
              : selected.empty}
        </p>
      ) : (
        <figure className={styles.figure}>
          <div className={styles.chart} aria-hidden="true">
            <div className={styles.scale}>
              <span>{number.format(highest)}</span>
              <span>0</span>
            </div>
            {interactive && typeof ResizeObserver === 'function' ? (
              <Suspense fallback={fallback}>
                <InteractivePlot key={metric + days.length} {...plot} />
              </Suspense>
            ) : (
              fallback
            )}
            <div className={styles.dates}>
              {days
                .filter(
                  (_, index) =>
                    index === 0 ||
                    index === Math.floor(last / 2) ||
                    index === last,
                )
                .map(({ date, day }) => (
                  <time key={day} dateTime={day}>
                    {shortDate.format(date)}
                  </time>
                ))}
            </div>
          </div>
          <figcaption className={styles.srOnly}>
            {metric === 'both'
              ? 'Просмотры и открытия телефона по дням на общей шкале.'
              : `${selected.label} по дням.`}{' '}
            Точные значения в таблице ниже.
          </figcaption>
        </figure>
      )}

      {days.length > 0 && (
        <details className={styles.values}>
          <summary>Показатели по дням</summary>
          <table aria-label="Просмотры и открытия телефона по дням">
            <thead>
              <tr>
                <th scope="col">Дата</th>
                {metrics.map(({ key, label }) => (
                  <th key={key} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((point) => (
                <tr key={point.day}>
                  <th scope="row">
                    <time dateTime={point.day}>{point.label}</time>
                  </th>
                  {metrics.map(({ key }) => (
                    <td key={key}>{number.format(point[key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
