'use client';

import { memo, useId } from 'react';
import { Area, AreaChart } from 'recharts';
import styles from './cabinet-inventory-grid.module.css';

const ViewTrend = memo(function ViewTrend({
  daily,
  compact,
}: {
  daily: readonly number[];
  compact: boolean;
}) {
  const gradient = useId();
  if (
    daily.length !== 14 ||
    !daily.every((value) => Number.isSafeInteger(value) && value >= 0)
  )
    return null;
  const label =
    'Просмотры по дням за 14 дней, включая сегодня (UTC): ' + daily.join(', ');
  return (
    <div
      className={styles.trend}
      data-view-trend
      role="img"
      aria-label={label}
      title={label}
    >
      {!compact && <span>Просмотры за 14 дней</span>}
      <AreaChart
        width={compact ? 78 : 110}
        height={compact ? 26 : 32}
        data={daily.map((views) => ({ views }))}
        margin={{ left: 2, right: 2, top: 3, bottom: 3 }}
        accessibilityLayer={false}
      >
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.34} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="views"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          fill={'url(#' + gradient + ')'}
          fillOpacity={1}
          dot={false}
          activeDot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </div>
  );
});

export default ViewTrend;
