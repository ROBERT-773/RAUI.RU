'use client';

import {
  Bar,
  BarChart,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import type { ActivityPlotProps } from './listing-activity-chart';
import styles from './listing-activity-chart.module.css';

const number = new Intl.NumberFormat('ru-RU');
const colors = {
  views: 'var(--activity-views-bar)',
  contactReveals: 'var(--activity-contacts-ink)',
};

export default function ListingActivityPlot({
  days,
  series,
  highest,
}: ActivityPlotProps) {
  const paired = series.length === 2;
  return (
    <div
      className={styles.plot + ' ' + styles.interactive}
      data-activity-plot="recharts"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={days}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          barCategoryGap={paired ? '8%' : '12%'}
          barGap="8%"
          accessibilityLayer={false}
        >
          <XAxis hide dataKey="day" />
          <YAxis
            hide
            domain={[0, highest]}
            allowDataOverflow
            allowDecimals={false}
          />
          <Tooltip
            shared
            isAnimationActive={false}
            cursor={{ fill: 'var(--cabinet-graph)', fillOpacity: 0.14 }}
            position={{ x: 0, y: 0 }}
            wrapperStyle={{ width: '100%', pointerEvents: 'none' }}
            content={({ active, label }) => {
              const index = days.findIndex((point) => point.day === label);
              const point = days[index];
              if (!active || !point) return null;
              return (
                <div
                  className={styles.tooltip}
                  data-activity-tooltip={point.day}
                  data-align-end={index < days.length / 2}
                >
                  <time dateTime={point.day}>{point.label}</time>
                  {series.map(({ key, label: name }) => (
                    <span key={key}>
                      {name} <strong>{number.format(point[key])}</strong>
                    </span>
                  ))}
                </div>
              );
            }}
          />
          {series.map(({ key, label }) => (
            <Bar
              key={key}
              dataKey={key}
              name={label}
              fill={colors[key]}
              maxBarSize={paired ? 18 : 28}
              isAnimationActive={false}
              shape={({
                x,
                y,
                width,
                height,
                originalDataIndex,
              }: BarShapeProps) => (
                <Rectangle
                  x={x}
                  y={y}
                  width={width}
                  height={height}
                  radius={[2, 2, 0, 0]}
                  data-day={days[originalDataIndex]?.day}
                  data-metric={key}
                  fill={colors[key]}
                />
              )}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
