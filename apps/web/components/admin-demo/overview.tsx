import { useState } from 'react';
import { isUnread } from './inbox';
import {
  ArrowUpRight,
  ArrowRight,
  Building2,
  Users,
  ScanSearch,
  Landmark,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
} from 'recharts';
import { photoUrl } from './preview-media';
import { currency, type Desk } from './model';
import { Avatar, Empty } from './common';

const priorityReasons = new Set(['Человек на фото', 'Контакты в описании']);

const stock = [
  35, 46, 43, 69, 55, 80, 54, 38, 53, 49, 68, 82, 71, 78, 90, 91, 69, 77, 59,
  48, 62, 54, 82, 102, 87, 104, 121, 112, 139, 112, 122, 89, 116, 124, 91, 81,
  120, 139, 130, 142, 107, 138, 124, 144, 157, 141, 100, 123, 111, 132, 107,
  124, 162, 150, 180, 167, 150, 183, 175, 208,
];
const daily = stock.map((ads, i) => ({
  ads,
  people:
    Math.round(ads * [0.45, 0.53, 0.42, 0.49, 0.43][i % 5]!) + (i % 3) * 7,
  day: new Date(Date.UTC(2026, 11, 14 - stock.length + i + 1))
    .toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    })
    .replace('.', ''),
}));
function total(rows: typeof daily, k: 'ads' | 'people') {
  return rows.reduce((a, b) => a + b[k], 0);
}
function change(now: number, previous: number) {
  const diff = Math.round(((now - previous) * 100) / previous);
  return (diff > 0 ? '+' : '') + diff + '%';
}
function Mini({ color, series }: { color: string; series: number[] }) {
  const hi = Math.max(...series),
    lo = Math.min(...series);
  const ys = series.map((y) => 31 - ((y - lo) * 25) / Math.max(1, hi - lo));
  const points = ys
    .map((y, i) => {
      const x = (i * 100) / (ys.length - 1);
      const mid = x - 50 / (ys.length - 1);
      return i
        ? 'C' + mid + ' ' + ys[i - 1] + ' ' + mid + ' ' + y + ' ' + x + ' ' + y
        : 'M0 ' + y;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 100 38" className="rd-spark" aria-hidden>
      <defs>
        <linearGradient id={'trend' + color} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".17" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={points + ' V38 H0 Z'} fill={'url(#trend' + color + ')'} />
      <path
        d={points}
        stroke="currentColor"
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Overview({ view, go, open }: Desk) {
  const [range, setRange] = useState(14);
  const [show, setShow] = useState({ ads: true, people: true });
  const rows = daily.slice(-range),
    previous = daily.slice(-range * 2, -range);
  const data = view.owner!;
  const stats = [
    {
      title: 'Новые объявления',
      icon: Building2,
      value: total(rows, 'ads'),
      color: 'blue',
      detail: change(total(rows, 'ads'), total(previous, 'ads')),
      series: [4, 8, 7, 5, 10, 9, 12, 10, 11, 16],
      click: () => open('published'),
    },
    {
      title: 'На модерации',
      icon: ScanSearch,
      value: view.queue.length,
      color: 'red',
      detail: 'В очереди',
      series: [4, 4, 6, 7, 5, 4, 6, 4, 7, view.queue.length],
      click: () => go('moderation'),
    },
    {
      title: 'Новые пользователи',
      icon: Users,
      value: total(rows, 'people'),
      color: 'violet',
      detail: change(total(rows, 'people'), total(previous, 'people')),
      series: [4, 5, 4, 6, 8, 7, 10, 9, 13, 14],
      click: () => go('users'),
    },
    {
      title: 'Заявки на ипотеку',
      icon: Landmark,
      value: data.loans.length,
      color: 'gold',
      detail:
        '+' + data.loans.filter((l) => l.status === 'Новая').length + ' новых',
      series: [3, 7, 4, 8, 10, 7, 9, 8, 12, 14],
      click: () => go('leads'),
    },
  ];
  const chart = [
    ['ads', 'Объявления', '#2e63e1'],
    ['people', 'Пользователи', '#e0a236'],
  ] as const;
  return (
    <>
      <div className="rd-heading">
        <h1>Обзор портала</h1>
        <label className="rd-period">
          <CalendarDays size={16} />
          <select
            aria-label="Период статистики"
            value={range}
            onChange={(e) => setRange(Number(e.target.value))}
          >
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                За {n} дней
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
      </div>
      <div className="rd-stats">
        {stats.map(
          ({ title, value, icon: Icon, color, detail, series, click }) => (
            <button
              key={title}
              className={'rd-card rd-stat rd-' + color}
              onClick={click}
            >
              <span className="rd-row">
                <span className="rd-square">
                  <Icon size={19} />
                </span>
                {title}
              </span>
              <span className="rd-statbottom">
                <span>
                  <strong>{value.toLocaleString('ru-RU')}</strong>
                  <span
                    className={
                      'rd-badge rd-' +
                      (color === 'red'
                        ? 'red'
                        : detail.startsWith('-')
                          ? 'red'
                          : 'green')
                    }
                  >
                    {detail.startsWith('+') && color !== 'gold' && (
                      <ArrowUpRight size={13} />
                    )}
                    {detail}
                  </span>
                </span>
                <Mini color={color} series={series} />
              </span>
            </button>
          ),
        )}
      </div>
      <div className="rd-bento">
        <div className="rd-card rd-activity">
          <div className="rd-line">
            <h2>Активность портала</h2>
            <span className="rd-muted">
              {rows[0]!.day} — {rows.at(-1)!.day}
            </span>
          </div>
          <div className="rd-legend">
            {chart.map(([key, title, color]) => (
              <button
                key={key}
                aria-pressed={show[key]}
                onClick={() => setShow({ ...show, [key]: !show[key] })}
                disabled={show[key] && !(show.ads && show.people)}
              >
                <i style={{ background: color }} />
                {title}
              </button>
            ))}
          </div>
          <div
            className="rd-plot"
            role="group"
            aria-label="Динамика новых объявлений и регистраций"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart
                data={rows}
                margin={{ top: 8, right: 12, left: 2, bottom: 0 }}
              >
                <defs>
                  {chart.map(([key, , color]) => (
                    <linearGradient
                      key={key}
                      id={key}
                      x1="0"
                      x2="0"
                      y1="0"
                      y2="1"
                    >
                      <stop stopColor={color} stopOpacity=".2" />
                      <stop offset="1" stopColor={color} stopOpacity=".01" />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  stroke="#e8ecf4"
                  strokeDasharray="4 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: '#67758a' }}
                  tickMargin={11}
                  minTickGap={23}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={33}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: '#67758a' }}
                  tickMargin={9}
                />
                <Tooltip
                  cursor={{ stroke: '#9baecc', strokeDasharray: '4 4' }}
                  contentStyle={{
                    fontSize: 13,
                    borderRadius: 12,
                    border: '1px solid #e4e9f2',
                    boxShadow: '0 8px 26px #17345112',
                  }}
                />
                {chart.map(([key, title, color]) => (
                  <Area
                    key={key}
                    dataKey={key}
                    name={title}
                    hide={!show[key]}
                    stroke={color}
                    strokeWidth={2.6}
                    fill={'url(#' + key + ')'}
                    type="monotone"
                    isAnimationActive={false}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div
          className="rd-card rd-recent rd-queue"
          role="group"
          aria-labelledby="rd-queue-title"
        >
          <div className="rd-line">
            <h2 id="rd-queue-title">Очередь проверки</h2>
            <span className="rd-badge rd-red">{view.queue.length}</span>
          </div>
          {view.queue.slice(0, 3).map((row) => (
            <button
              key={row.id}
              className="rd-item"
              onClick={() => go('moderation', row.id)}
            >
              <img
                width={65}
                height={52}
                src={photoUrl(row.photos[0]!)}
                alt=""
              />
              <span className="rd-column">
                <b>{row.title}</b>
                <span
                  className={
                    'rd-badge rd-reason ' +
                    (priorityReasons.has(row.reason) ? 'rd-red' : 'rd-gold')
                  }
                >
                  {row.reason}
                </span>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!view.queue.length && <Empty>Все объявления проверены</Empty>}
          <button className="rd-link rd-row" onClick={() => go('moderation')}>
            Перейти к модерации
            <ArrowRight size={16} />
          </button>
        </div>
        <div
          className="rd-card rd-recent rd-support"
          role="group"
          aria-labelledby="rd-support-title"
        >
          <div className="rd-line">
            <h2 id="rd-support-title">Последние обращения</h2>
            <button className="rd-link" onClick={() => go('chat')}>
              Все обращения
              <ArrowRight size={15} />
            </button>
          </div>
          {view.threads.slice(0, 4).map((t) => (
            <button
              className="rd-item"
              key={t.id}
              onClick={() => go('chat', t.id)}
            >
              <Avatar name={t.name} />
              <span className="rd-column">
                <b>{t.name}</b>
                <small>{t.topic}</small>
              </span>
              <span
                className={'rd-badge ' + (t.closed ? 'rd-green' : 'rd-blue')}
              >
                {t.closed ? 'Закрыто' : isUnread(t) ? 'Новое' : 'В работе'}
              </span>
              <small>{t.messages.at(-1)?.time}</small>
            </button>
          ))}
        </div>
        <div
          className="rd-card rd-recent rd-loans"
          role="group"
          aria-labelledby="rd-loans-title"
        >
          <div className="rd-line">
            <h2 id="rd-loans-title">Ипотечные заявки</h2>
            <button className="rd-link" onClick={() => go('leads')}>
              Все <ArrowRight size={15} />
            </button>
          </div>
          {data.loans.slice(0, 4).map((row) => (
            <button
              className="rd-item"
              key={row.id}
              onClick={() => open('loan', row.id)}
            >
              <span className="rd-column">
                <b>{row.name}</b>
                <small>
                  <Clock3 size={12} /> {row.date}
                </small>
              </span>
              <b>{currency(row.amount)}</b>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
