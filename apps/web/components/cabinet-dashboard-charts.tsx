'use client';

import { useId, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export type CabinetDashboardDay = {
  date: string;
  views: number | null;
  contactOpens?: number | null | undefined;
  leads?: number | null | undefined;
};

type Metric = Exclude<keyof CabinetDashboardDay, 'date'>;
type ChartDay = { date: string } & Record<Metric, number | null>;

const metrics = {
  views: { label: 'Просмотры', color: 'var(--cabinet-graph)' },
  contactOpens: {
    label: 'Открытия телефона',
    color: 'var(--cabinet-tone-clients)',
  },
  leads: { label: 'Заявки', color: 'var(--cabinet-tone-wallet)' },
} as const;
const compactNumber = new Intl.NumberFormat('ru-RU', { notation: 'compact' });
const totalNumber = new Intl.NumberFormat('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const longDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function displayDate(value: string, format: Intl.DateTimeFormat) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? format.format(timestamp) : '';
}

function count(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function latestWeek(series: readonly CabinetDashboardDay[]): ChartDay[] {
  const entries = new Map<string, ChartDay>();
  let latest = Number.NEGATIVE_INFINITY;
  for (const { date, views, contactOpens, leads } of series) {
    const timestamp = Date.parse(date);
    if (!Number.isFinite(timestamp)) continue;
    const day = new Date(timestamp).toISOString().slice(0, 10);
    latest = Math.max(latest, Date.parse(day));
    entries.set(day, {
      date: day,
      views: count(views),
      contactOpens: count(contactOpens),
      leads: count(leads),
    });
  }
  if (!Number.isFinite(latest)) return [];
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(latest - (6 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return (
      entries.get(date) ?? {
        date,
        views: null,
        contactOpens: null,
        leads: null,
      }
    );
  });
}

const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: 'var(--cabinet-muted)', fontSize: 11 },
};
const margin = { top: 10, right: 8, bottom: 3, left: 0 };
const yAxis = {
  ...axis,
  width: 36,
  allowDecimals: false,
  tickFormatter: (value: number) => compactNumber.format(value),
};
const xAxis = {
  ...axis,
  dataKey: 'date',
  interval: 'preserveStartEnd' as const,
  minTickGap: 16,
  tickMargin: 8,
  tickFormatter: (date: string) => displayDate(date, shortDate),
};
const tooltip = {
  isAnimationActive: false,
  labelFormatter: (date: unknown) =>
    typeof date === 'string' ? displayDate(date, longDate) : '',
  contentStyle: {
    borderRadius: '0.75rem',
    border: '1px solid var(--cabinet-line)',
    backgroundColor: 'var(--cabinet-surface)',
    fontSize: '0.8125rem',
  },
  labelStyle: { color: 'var(--cabinet-ink)', fontWeight: 700 },
  itemStyle: { color: 'var(--cabinet-ink)' },
};

function ChartCard({
  title,
  days,
  keys,
  zeroNote,
  children,
}: {
  title: string;
  days: ChartDay[];
  keys: readonly Metric[];
  zeroNote: string;
  children: ReactNode;
}) {
  const heading = useId();
  const availableKeys = keys.filter((key) =>
    days.some((day) => day[key] !== null),
  );
  const hasData = availableKeys.length > 0;
  const hasPositive = days.some((day) =>
    keys.some((key) => (day[key] ?? 0) > 0),
  );
  const complete =
    days.length === 7 &&
    days.every((day) => keys.every((key) => day[key] !== null));
  return (
    <section
      aria-labelledby={heading}
      className="tw:min-w-0 tw:rounded-2xl tw:border tw:border-[var(--cabinet-line)] tw:bg-[var(--cabinet-surface)] tw:p-4 tw:sm:p-5"
    >
      <h3
        id={heading}
        className="tw:m-0 tw:mb-4 tw:text-base tw:leading-tight tw:font-semibold tw:text-[color:var(--cabinet-ink)]"
      >
        {title}
      </h3>
      {keys.length > 1 && hasData && (
        <ul
          aria-label="Показатели графика"
          className="tw:m-0 tw:mb-2 tw:flex tw:list-none tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:p-0 tw:text-xs tw:text-[color:var(--cabinet-muted)]"
        >
          {keys.map((key) => (
            <li key={key} className="tw:inline-flex tw:items-center tw:gap-1.5">
              {availableKeys.includes(key) && (
                <span
                  aria-hidden="true"
                  className="tw:size-2.5 tw:rounded-sm"
                  style={{ backgroundColor: metrics[key].color }}
                />
              )}
              {metrics[key].label}
              {!availableKeys.includes(key) && ' · нет данных'}
            </li>
          ))}
        </ul>
      )}
      {hasPositive ? (
        <div className="tw:h-48 tw:min-w-0 tw:sm:h-52">{children}</div>
      ) : (
        <p className="tw:m-0 tw:flex tw:min-h-40 tw:items-center tw:justify-center tw:rounded-xl tw:bg-[var(--cabinet-raised)] tw:px-4 tw:text-center tw:text-sm tw:text-[color:var(--cabinet-muted)]">
          {hasData
            ? complete
              ? zeroNote
              : 'В доступных данных нет активности.'
            : 'Нет данных за неделю.'}
        </p>
      )}
      {hasData && (
        <div className="tw:sr-only">
          <table aria-label={`${title} по дням`}>
            <thead>
              <tr>
                <th scope="col">Дата</th>
                {keys.map((key) => (
                  <th key={key} scope="col">
                    {metrics[key].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{displayDate(day.date, longDate)}</th>
                  {keys.map((key) => {
                    const value = day[key];
                    return (
                      <td key={key}>
                        {value === null
                          ? 'Нет данных'
                          : totalNumber.format(value)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function CabinetDashboardCharts({
  series,
}: {
  series: readonly CabinetDashboardDay[];
}) {
  const gradient = useId();
  const days = latestWeek(series);
  const hasContactOpens = days.some(
    ({ contactOpens }) => contactOpens !== null,
  );
  const hasLeads = days.some(({ leads }) => leads !== null);
  return (
    <div className="tw:grid tw:min-w-0 tw:gap-4 tw:xl:grid-cols-2">
      <ChartCard
        title="Динамика просмотров"
        days={days}
        keys={['views']}
        zeroNote="За неделю просмотров не было."
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 320, height: 192 }}
        >
          <AreaChart
            data={days}
            margin={margin}
            accessibilityLayer
            aria-label="График просмотров по дням"
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={metrics.views.color}
                  stopOpacity={0.22}
                />
                <stop
                  offset="100%"
                  stopColor={metrics.views.color}
                  stopOpacity={0.025}
                />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--cabinet-line)" />
            <XAxis {...xAxis} />
            <YAxis {...yAxis} />
            <Tooltip {...tooltip} />
            <Area
              type="linear"
              dataKey="views"
              name={metrics.views.label}
              stroke={metrics.views.color}
              strokeWidth={2.25}
              fill={`url(#${gradient})`}
              baseValue={0}
              connectNulls={false}
              dot={{ r: 2.5, fill: 'var(--cabinet-surface)', strokeWidth: 1.5 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>
      <ChartCard
        title="Открытия телефона и заявки"
        days={days}
        keys={['contactOpens', 'leads']}
        zeroNote="За неделю открытий телефона и заявок не было."
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 320, height: 192 }}
        >
          <BarChart
            data={days}
            margin={margin}
            accessibilityLayer
            aria-label="График открытий телефона и заявок по дням"
            barGap={4}
          >
            <CartesianGrid vertical={false} stroke="var(--cabinet-line)" />
            <XAxis {...xAxis} />
            <YAxis {...yAxis} />
            <Tooltip {...tooltip} cursor={{ fill: 'var(--cabinet-raised)' }} />
            {hasContactOpens && (
              <Bar
                dataKey="contactOpens"
                name={metrics.contactOpens.label}
                fill={metrics.contactOpens.color}
                radius={[4, 4, 0, 0]}
                maxBarSize={20}
                isAnimationActive={false}
              />
            )}
            {hasLeads && (
              <Bar
                dataKey="leads"
                name={metrics.leads.label}
                fill={metrics.leads.color}
                radius={[4, 4, 0, 0]}
                maxBarSize={20}
                isAnimationActive={false}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
