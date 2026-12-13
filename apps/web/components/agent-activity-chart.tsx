'use client';

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import s from './agent-activity-chart.module.css';

export type ActivityPoint = {
  date: string;
  label: string;
  views: number;
  reveals: number;
  leads: number;
  publishedListings?: number | null;
};

const series = [
  {
    key: 'views',
    label: 'Просмотры',
    color: 'var(--activity-views)',
    dash: 'none',
  },
  {
    key: 'reveals',
    label: 'Запросы телефона',
    color: 'var(--activity-reveals)',
    dash: '6 4',
  },
  {
    key: 'leads',
    label: 'Новые заявки',
    color: 'var(--activity-leads)',
    dash: '2 4',
  },
] as const;

const axisNumber = new Intl.NumberFormat('ru-RU', { notation: 'compact' });
const inventorySeries = [
  {
    key: 'publishedListings',
    label: 'Активные объявления',
    color: 'var(--activity-views)',
    dash: 'none',
  },
] as const;

export default function AgentActivityChart({
  points,
  inventory = false,
}: {
  points: ActivityPoint[];
  inventory?: boolean;
}) {
  return (
    <>
      {!inventory && (
        <ul className={s.legend} aria-label="Показатели графика">
          {series.map((metric) => (
            <li key={metric.key}>
              <svg width="22" height="8" aria-hidden="true">
                <path
                  d="M1 4h20"
                  stroke={metric.color}
                  strokeWidth="2"
                  strokeDasharray={metric.dash}
                />
              </svg>
              {metric.label}
            </li>
          ))}
        </ul>
      )}
      <div className={inventory ? s.inventoryPlot : s.plot}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart
            data={points}
            accessibilityLayer
            aria-label={
              inventory
                ? 'График активных объявлений'
                : 'График активности по дням'
            }
            margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--line, #dce4e8)" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={22}
              interval="preserveStartEnd"
              tickMargin={9}
              tick={{ fontSize: 12, fill: 'var(--muted, #526878)' }}
            />
            <YAxis
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              width={42}
              tickFormatter={(value: number) => axisNumber.format(value)}
              tick={{ fontSize: 12, fill: 'var(--muted, #526878)' }}
            />
            <Tooltip
              isAnimationActive={false}
              contentStyle={{
                border: '1px solid var(--line, #dce4e8)',
                borderRadius: 10,
                backgroundColor: 'var(--cabinet-surface)',
                color: 'var(--cabinet-ink)',
                fontSize: '0.85rem',
              }}
            />
            {(inventory ? inventorySeries : series).map((metric) => (
              <Line
                key={metric.key}
                dataKey={metric.key}
                name={metric.label}
                stroke={metric.color}
                strokeWidth={2}
                strokeDasharray={metric.dash}
                type={inventory ? 'stepAfter' : 'linear'}
                dot={inventory ? { r: 2 } : false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
