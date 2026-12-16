'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { TrainFront } from 'lucide-react';
import { ExtraCard } from './listing-field-card';
import { api } from '../lib/client';
import {
  listingMetroSlots,
  type ListingMetroSlot,
} from '../lib/listing-metro-fields';
import { nearbyMetroStations, stationNameKey } from '../lib/nearby-metro';
import styles from './listing-station-choices.module.css';

type Point = { lat: number; lon: number };
type Route = { walkMinutes: number | null; transitMinutes: number | null };
type Selection = { name: string; walk: string; transit: string };
const emptySelection: Selection = { name: '', walk: '', transit: '' };
const slotLabels = ['Основная', 'Вторая', 'Третья', 'Четвёртая'];
const removeLabels = [
  'Убрать основную',
  'Убрать вторую',
  'Убрать третью',
  'Убрать четвёртую',
];
const routeLimitMinutes = 30;

function routeMinutes(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : null;
}

function attributeText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
}

function readSelection(
  attributes: Readonly<Record<string, unknown>>,
  slot: ListingMetroSlot,
): Selection {
  return {
    name: attributeText(attributes[slot]),
    walk: attributeText(attributes[`${slot}_walk_minutes`]),
    transit: attributeText(attributes[`${slot}_transit_minutes`]),
  };
}

function selectionPatch(slot: ListingMetroSlot, value: Selection) {
  const extra = slot === 'metro_3' || slot === 'metro_4';
  return {
    [slot]: value.name,
    [`${slot}_walk_minutes`]: extra
      ? attributeText(routeMinutes(Number(value.walk)))
      : value.walk,
    [`${slot}_transit_minutes`]: extra
      ? attributeText(routeMinutes(Number(value.transit)))
      : value.transit,
  };
}

export default function ListingStationChoices({
  point,
  regionCode,
  attributes,
  disabled = false,
  collapsible = false,
  onChange,
}: {
  point?: Point | undefined;
  regionCode?: string | undefined;
  attributes: Readonly<Record<string, unknown>>;
  disabled?: boolean | undefined;
  collapsible?: boolean;
  onChange: (patch: Record<string, string>) => void;
}) {
  const [active, setActive] = useState<{
    slot: number;
    point?: Point | undefined;
  }>({ slot: 0 });
  const latitude = point?.lat;
  const longitude = point?.lon;
  const search = useMemo(() => {
    if (latitude === undefined || longitude === undefined) return;
    const stations = nearbyMetroStations(latitude, longitude);
    if (stations.length)
      return { from: { lat: latitude, lon: longitude }, stations };
  }, [latitude, longitude]);
  const [attempt, setAttempt] = useState(0);
  const slotToFocus = useRef<number | null>(null);
  const [result, setResult] = useState<{
    search: NonNullable<typeof search>;
    failed?: boolean;
    options: (Route & { name: string; fastest: number })[];
  }>();

  useEffect(() => {
    if (!search) return;
    let active = true;
    void api<{ routes: Route[] }>('v1/geo/travel-time/stations', 'POST', {
      from: search.from,
      targets: search.stations.map(({ lat, lng }) => ({ lat, lon: lng })),
    })
      .then(({ routes }) => {
        if (!active) return;
        const options = search.stations.flatMap(({ name }, index) => {
          const route = routes[index];
          const walkMinutes = routeMinutes(route?.walkMinutes);
          const transitMinutes = routeMinutes(route?.transitMinutes);
          const fastest = Math.min(
            walkMinutes ?? Infinity,
            transitMinutes ?? Infinity,
          );
          return fastest <= routeLimitMinutes
            ? [{ name, walkMinutes, transitMinutes, fastest }]
            : [];
        });
        setResult({
          search,
          options: options.sort((a, b) => a.fastest - b.fastest),
        });
      })
      .catch(() => {
        if (active) setResult({ search, options: [], failed: true });
      });
    return () => {
      active = false;
    };
  }, [search, attempt]);

  const slots = listingMetroSlots.map((field) => ({
    field,
    selection: readSelection(attributes, field),
  }));
  const currentIndex =
    slots[0]!.selection.name &&
    active.point?.lat === latitude &&
    active.point?.lon === longitude
      ? active.slot
      : 0;
  const current = slots[currentIndex]!;
  const hasSelection = slots.some(({ selection }) => selection.name);
  const limit = regionCode === 'moscow' ? 4 : 3;
  const options =
    result && result.search === search ? result.options.slice(0, limit) : [];
  const loading = search !== undefined && result?.search !== search;
  const failed = result?.search === search && result?.failed;
  if (!loading && !failed && !options.length && !hasSelection) return null;

  const byName = new Map(
    slots
      .filter(({ selection }) => selection.name)
      .map((slot) => [stationNameKey(slot.selection.name), slot]),
  );
  const nextIndex = slots.findIndex(
    ({ selection }, index) => index >= 2 && index < limit && !selection.name,
  );
  const canAdd =
    nextIndex >= 2 &&
    nextIndex !== currentIndex &&
    slots[1]!.selection.name &&
    options.some(({ name }) => !byName.has(stationNameKey(name)));

  function activate(slot: number) {
    setActive({ slot, point });
  }

  function choose(name: string, route: Route) {
    const key = stationNameKey(name);
    if (key === stationNameKey(current.selection.name)) return;
    const other = byName.get(key);
    if (other) {
      if (!current.selection.name) return;
      onChange({
        ...selectionPatch(current.field, other.selection),
        ...selectionPatch(other.field, current.selection),
      });
      return;
    }
    onChange(
      selectionPatch(current.field, {
        name,
        walk: attributeText(route.walkMinutes),
        transit: attributeText(route.transitMinutes),
      }),
    );
  }

  function clearSelection() {
    const following = slots
      .slice(currentIndex + 1)
      .map(({ selection }) => selection)
      .filter(({ name }) => name);
    const patch = slots
      .slice(currentIndex)
      .flatMap(({ field, selection }, index) => {
        const next = following[index] ?? emptySelection;
        return selection.name || next.name ? [selectionPatch(field, next)] : [];
      });
    onChange(Object.assign({}, ...patch));
    if (!following.length) {
      const remaining = currentIndex >= 2 ? currentIndex - 1 : currentIndex;
      slotToFocus.current = remaining;
      activate(remaining);
    }
  }

  const stationFields = (
    <fieldset className={styles.root} disabled={disabled}>
      <legend>Ближайшие станции</legend>
      {(options.length > 0 || hasSelection) && (
        <div className={styles.slots} role="group" aria-label="Выбор станции">
          {slots.map(
            ({ field, selection }, index) =>
              (index < 2 || selection.name || index === currentIndex) && (
                <button
                  key={field}
                  type="button"
                  ref={(button) => {
                    // Adding or clearing a station removes the triggering button.
                    if (button && slotToFocus.current === index) {
                      slotToFocus.current = null;
                      button.focus();
                    }
                  }}
                  aria-pressed={index === currentIndex}
                  disabled={index === 1 && !slots[0]!.selection.name}
                  onClick={() => activate(index)}
                >
                  {slotLabels[index]}
                  {selection.name && <span>{selection.name}</span>}
                </button>
              ),
          )}
        </div>
      )}
      {loading && <p role="status">Проверяем время до станций…</p>}
      {failed && (
        <>
          <p role="alert">Не удалось рассчитать время до станций.</p>
          <button
            type="button"
            className={styles.remove}
            onClick={() => {
              setResult(undefined);
              setAttempt((value) => value + 1);
            }}
          >
            Повторить расчёт
          </button>
        </>
      )}
      {options.length > 0 && (
        <ul className={styles.choices} aria-label="Варианты станций">
          {options.map((option) => {
            const key = stationNameKey(option.name);
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-pressed={key === stationNameKey(current.selection.name)}
                  disabled={!current.selection.name && byName.has(key)}
                  onClick={() => choose(option.name, option)}
                >
                  {option.name}
                  {option.walkMinutes !== null && (
                    <span>
                      Пешком{' '}
                      <span className={styles.duration}>
                        {option.walkMinutes} мин
                      </span>
                    </span>
                  )}
                  {option.transitMinutes !== null && (
                    <span>
                      На транспорте{' '}
                      <span className={styles.duration}>
                        {option.transitMinutes} мин
                      </span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && (
        <button
          type="button"
          className={styles.remove}
          onClick={() => {
            slotToFocus.current = nextIndex;
            activate(nextIndex);
          }}
        >
          Добавить станцию
        </button>
      )}
      {current.selection.name && (
        <button
          type="button"
          className={styles.remove}
          onClick={clearSelection}
        >
          {removeLabels[currentIndex]}
        </button>
      )}
    </fieldset>
  );
  if (!collapsible || ((loading || failed) && !hasSelection))
    return stationFields;
  const choices = new Set([
    ...byName.keys(),
    ...options.map(({ name }) => stationNameKey(name)),
  ]);
  return (
    <ExtraCard
      title="Метро и МЦД"
      icon={TrainFront}
      answers={slots
        .slice(0, Math.min(limit, choices.size))
        .map(({ selection }) => selection.name)}
    >
      {stationFields}
    </ExtraCard>
  );
}
