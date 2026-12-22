'use client';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { TravelTimeFilter } from '@raui/types/product';
import { api } from '../lib/client';
import MapIcon from './map-icon';
import styles from './travel-time-tool.module.css';

export type TravelPoint = Pick<TravelTimeFilter, 'latitude' | 'longitude'>;
type Address = TravelPoint & { formatted: string; locality: string };
const modes = {
  pedestrian: 'Пешком',
  bicycle: 'На велосипеде',
  auto: 'На автомобиле',
} as const;
const times = [10, 15, 20, 30, 45] as const;

export default function TravelTimeTool({
  onApply,
  selectedPoint,
  picking,
  onPick,
  initial,
  regionCode,
  locality,
}: {
  onApply: (value: TravelTimeFilter) => void;
  selectedPoint: TravelPoint | null;
  picking: boolean;
  onPick: (active: boolean) => void;
  initial?: TravelTimeFilter | undefined;
  regionCode?: string | undefined;
  locality?: string | undefined;
}) {
  const [open, setOpen] = useState(Boolean(initial));
  const [text, setText] = useState('');
  const [choice, setChoice] = useState<Address | null>(null);
  const [useMap, setUseMap] = useState(Boolean(initial));
  const [matches, setMatches] = useState<{
    key: string;
    items: Address[];
    failed: boolean;
  } | null>(null);
  const [mode, setMode] = useState<TravelTimeFilter['mode']>(
    initial?.mode ?? 'pedestrian',
  );
  const [minutes, setMinutes] = useState<TravelTimeFilter['minutes']>(
    initial?.minutes ?? 15,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      revision.current++;
    },
    [],
  );
  const query = text.trim();
  const point = choice ?? (useMap ? selectedPoint : null);
  useEffect(() => {
    if (!open || choice || useMap || query.length < 3) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      if (regionCode) params.set('regionCode', regionCode);
      if (locality) params.set('locality', locality);
      void api<Address[]>('v1/geo/catalogue-addresses?' + params).then(
        (items) => {
          if (active) setMatches({ key: query, items, failed: false });
        },
        () => {
          if (active) setMatches({ key: query, items: [], failed: true });
        },
      );
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, choice, useMap, open, regionCode, locality]);
  const visible = matches?.key === query && !choice && !useMap ? matches : null;
  function cancel() {
    revision.current++;
    setBusy(false);
    setError('');
    setOpen(false);
    onPick(false);
    button.current?.focus();
  }
  async function apply() {
    if (!point || picking || busy) return;
    const serial = ++revision.current;
    const filter = {
      latitude: point.latitude,
      longitude: point.longitude,
      mode,
      minutes,
    };
    setBusy(true);
    setError('');
    try {
      await api('v1/geo/travel-time', 'POST', filter);
      if (revision.current === serial) onApply(filter);
    } catch (cause) {
      if (revision.current === serial)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Не удалось рассчитать время в пути.',
        );
    } finally {
      if (revision.current === serial) setBusy(false);
    }
  }
  const autoApply = useEffectEvent(() => {
    void apply();
  });
  const latitude = point?.latitude;
  const longitude = point?.longitude;
  useEffect(() => {
    if (
      !open ||
      latitude === undefined ||
      longitude === undefined ||
      picking ||
      (initial?.latitude === latitude &&
        initial.longitude === longitude &&
        initial.minutes === minutes &&
        initial.mode === mode)
    )
      return;
    const timer = window.setTimeout(() => autoApply(), 300);
    return () => window.clearTimeout(timer);
  }, [open, latitude, longitude, minutes, mode, picking, initial]);
  return (
    <div
      className={styles.tool}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          cancel();
        }
      }}
    >
      <button
        type="button"
        ref={button}
        title="Поиск по времени в пути"
        aria-label="По времени в пути"
        data-map-tool="travel"
        aria-expanded={open}
        onClick={() => (open ? cancel() : setOpen(true))}
      >
        <MapIcon name="clock" />
        <span>В пути</span>
      </button>
      {open && (
        <div className={styles.fields}>
          <label>
            Адрес отправления
            <input
              type="text"
              maxLength={150}
              autoComplete="off"
              value={text}
              disabled={busy}
              onChange={(e) => {
                setText(e.target.value);
                setChoice(null);
                setUseMap(false);
                setError('');
                onPick(false);
              }}
            />
          </label>
          {visible &&
            (visible.items.length ? (
              <ul className={styles.options}>
                {visible.items.map((a) => (
                  <li key={a.formatted + a.latitude + a.longitude}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setChoice(a);
                        setText(a.formatted);
                        setUseMap(false);
                        onPick(false);
                        setError('');
                      }}
                    >
                      {a.formatted} · {a.locality}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">
                {visible.failed
                  ? 'Не удалось загрузить адреса. Можно выбрать точку на карте.'
                  : 'Адрес не найден. Можно выбрать точку на карте.'}
              </p>
            ))}
          <button
            type="button"
            disabled={busy}
            aria-pressed={picking}
            onClick={() => {
              setUseMap(true);
              setChoice(null);
              setText('');
              setError('');
              onPick(!picking);
            }}
          >
            {picking ? 'Отменить выбор точки' : 'Выбрать точку на карте'}
          </button>
          {picking && (
            <p role="status">Нажмите на карту или выберите её центр.</p>
          )}
          {point && !picking && (
            <p>
              Откуда —{' '}
              {choice?.formatted ??
                [point.latitude, point.longitude]
                  .map((x) => x.toFixed(5))
                  .join(', ')}
            </p>
          )}
          <label>
            Способ передвижения
            <select
              value={mode}
              disabled={busy}
              onChange={(e) =>
                setMode(e.target.value as TravelTimeFilter['mode'])
              }
            >
              {Object.entries(modes).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Время в пути
            <select
              value={minutes}
              disabled={busy}
              onChange={(e) =>
                setMinutes(
                  Number(e.target.value) as TravelTimeFilter['minutes'],
                )
              }
            >
              {times.map((m) => (
                <option key={m} value={m}>
                  {m} минут
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !point || picking}
            onClick={() => void apply()}
          >
            Показать объявления
          </button>
          {busy && <p role="status">Рассчитываем время по дорожной сети…</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
