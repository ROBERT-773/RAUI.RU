'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/client';
import { nearbyMetroStations, stationNameKey } from '../lib/nearby-metro';
import styles from './listing-station-choices.module.css';

type Point = { lat: number; lon: number };
type Route = { walkMinutes: number | null; transitMinutes: number | null };
type Slot = 'metro' | 'additional_metro';
type Selection = { name: string; walk: string; transit: string };
const emptySelection: Selection = { name: '', walk: '', transit: '' };
const slots = [
  { field: 'metro', label: 'Основная' },
  { field: 'additional_metro', label: 'Дополнительная' },
] as const;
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
  slot: Slot,
): Selection {
  return {
    name: attributeText(attributes[slot]),
    walk: attributeText(attributes[`${slot}_walk_minutes`]),
    transit: attributeText(attributes[`${slot}_transit_minutes`]),
  };
}

function selectionPatch(slot: Slot, value: Selection) {
  return {
    [slot]: value.name,
    [`${slot}_walk_minutes`]: value.walk,
    [`${slot}_transit_minutes`]: value.transit,
  };
}

export default function ListingStationChoices({
  point,
  regionCode,
  attributes,
  disabled = false,
  onChange,
}: {
  point?: Point | undefined;
  regionCode?: string | undefined;
  attributes: Readonly<Record<string, unknown>>;
  disabled?: boolean | undefined;
  onChange: (patch: Record<string, string>) => void;
}) {
  const [slot, setSlot] = useState<Slot>('metro');
  const latitude = point?.lat;
  const longitude = point?.lon;
  const search = useMemo(() => {
    if (latitude === undefined || longitude === undefined) return;
    const stations = nearbyMetroStations(latitude, longitude);
    if (stations.length)
      return { from: { lat: latitude, lon: longitude }, stations };
  }, [latitude, longitude]);
  const [result, setResult] = useState<{
    search: NonNullable<typeof search>;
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
        if (active) setResult({ search, options: [] });
      });
    return () => {
      active = false;
    };
  }, [search]);

  const primary = readSelection(attributes, 'metro');
  const secondary = readSelection(attributes, 'additional_metro');
  const currentSlot = primary.name ? slot : 'metro';
  const [selected, other, otherSlot] =
    currentSlot === 'metro'
      ? [primary, secondary, 'additional_metro' as const]
      : [secondary, primary, 'metro' as const];
  const options =
    result && result.search === search
      ? result.options.slice(0, regionCode === 'moscow' ? 4 : 3)
      : [];
  const loading = search !== undefined && result?.search !== search;
  if (!loading && !options.length && !primary.name && !secondary.name)
    return null;

  function choose(name: string, route: Route) {
    const key = stationNameKey(name);
    if (key === stationNameKey(selected.name)) return;
    if (key === stationNameKey(other.name)) {
      if (currentSlot === 'additional_metro' && !selected.name) return;
      onChange({
        ...selectionPatch(currentSlot, other),
        ...selectionPatch(otherSlot, selected),
      });
      return;
    }
    onChange(
      selectionPatch(currentSlot, {
        name,
        walk: attributeText(route.walkMinutes),
        transit: attributeText(route.transitMinutes),
      }),
    );
  }

  function clearSelection() {
    if (currentSlot === 'metro' && secondary.name) {
      onChange({
        ...selectionPatch('metro', secondary),
        ...selectionPatch('additional_metro', emptySelection),
      });
    } else {
      onChange(selectionPatch(currentSlot, emptySelection));
    }
  }

  return (
    <fieldset className={styles.root} disabled={disabled}>
      <legend>Ближайшие станции</legend>
      {(options.length > 0 || primary.name || secondary.name) && (
        <div className={styles.slots} role="group" aria-label="Выбор станции">
          {slots.map(({ field, label }) => (
            <button
              key={field}
              type="button"
              aria-pressed={field === currentSlot}
              disabled={field === 'additional_metro' && !primary.name}
              onClick={() => setSlot(field)}
            >
              {label}
              <span>{field === 'metro' ? primary.name : secondary.name}</span>
            </button>
          ))}
        </div>
      )}
      {loading && <p role="status">Проверяем время до станций…</p>}
      {options.length > 0 && (
        <ul className={styles.choices} aria-label="Варианты станций">
          {options.map((option) => {
            const key = stationNameKey(option.name);
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-pressed={key === stationNameKey(selected.name)}
                  disabled={
                    currentSlot === 'additional_metro' &&
                    !selected.name &&
                    key === stationNameKey(other.name)
                  }
                  onClick={() => choose(option.name, option)}
                >
                  {option.name}
                  {option.walkMinutes !== null && (
                    <span>Пешком {option.walkMinutes} мин</span>
                  )}
                  {option.transitMinutes !== null && (
                    <span>На транспорте {option.transitMinutes} мин</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selected.name && (
        <button
          type="button"
          className={styles.remove}
          onClick={clearSelection}
        >
          {currentSlot === 'metro'
            ? 'Убрать основную'
            : 'Убрать дополнительную'}
        </button>
      )}
    </fieldset>
  );
}
