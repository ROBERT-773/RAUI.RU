'use client';
import { trackInteraction } from '../lib/analytics';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { SearchDefinition } from '@raui/types/product';
import { encodeSearchDefinition } from '../lib/search-url-definition';
import { metroStationColor, metroSuggestions } from '../lib/metro-catalog';
import MetroStationDiagram from './metro-station-diagram';
import styles from './metro-search.module.css';

const cities = {
  moscow: 'Москва',
  saint_petersburg: 'Санкт-Петербург',
} as const;
const travelModes = {
  walking: {
    code: 'metro_walk_minutes',
    label: 'Пешком',
    limitLabel: 'Пешком до метро, не более (мин)',
  },
  transit: {
    code: 'metro_transit_minutes',
    label: 'На транспорте',
    limitLabel: 'До метро на транспорте, не более (мин)',
  },
} as const;
type City = keyof typeof cities;
type TravelMode = keyof typeof travelModes;
type StationSelection = { name: string; color?: string };

function schemeCity(region?: string, locality?: string): City | undefined {
  const named = Object.entries(cities).find(
    ([, name]) =>
      name.toLocaleLowerCase('ru') === locality?.trim().toLocaleLowerCase('ru'),
  )?.[0] as City | undefined;
  if (locality?.trim() && (!named || (region && region !== named))) return;
  if (region === 'moscow' || region === 'saint_petersburg') return region;
  if (!region) return named ?? 'moscow';
}

type Props = {
  regionCode?: string | undefined;
  definition?: SearchDefinition | undefined;
  onApply?: ((definition: SearchDefinition) => void) | undefined;
};

function MetroDialog({
  regionCode,
  definition,
  onApply,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const input = useId();
  const selectedTitle = useId();
  const [city, setCity] = useState(() =>
    schemeCity(regionCode, definition?.locality),
  );
  const legacy = definition?.attributes?.metro;
  const [selection, setSelection] = useState<StationSelection[]>(() =>
    [
      ...new Set(
        Array.isArray(definition?.metroStations)
          ? definition.metroStations.filter((name) => typeof name === 'string')
          : typeof legacy === 'string' && legacy
            ? [legacy]
            : [],
      ),
    ].map((name) => ({ name })),
  );
  const selected = useMemo(
    () => selection.map(({ name }) => name),
    [selection],
  );
  const [query, setQuery] = useState('');
  const [travel, setTravel] = useState(() => {
    const saved = definition?.attributes;
    const mode: TravelMode =
      !saved?.metro_walk_minutes && saved?.metro_transit_minutes
        ? 'transit'
        : 'walking';
    const range = saved?.[travelModes[mode].code];
    return {
      mode,
      minutes: typeof range === 'object' ? String(range.max ?? '') : '',
      replaced: false,
    };
  });
  const timeFilter = travelModes[travel.mode];
  const savedTime = definition?.attributes?.[timeFilter.code];
  const minimum =
    !travel.replaced && typeof savedTime === 'object'
      ? savedTime.min
      : undefined;
  const catalogueRegion = city ?? regionCode;
  const matches = query.trim()
    ? metroSuggestions(catalogueRegion, undefined, query)
    : [];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const next: SearchDefinition = {
      ...definition,
      limit: definition?.limit ?? 20,
    };
    delete next.cursor;
    const attributes = { ...next.attributes };
    delete attributes.metro;
    if (travel.replaced) {
      delete attributes.metro_walk_minutes;
      delete attributes.metro_transit_minutes;
    }
    if (travel.minutes || minimum !== undefined)
      attributes[timeFilter.code] = {
        ...(minimum !== undefined && { min: minimum }),
        ...(travel.minutes && { max: Number(travel.minutes) }),
      };
    else delete attributes[timeFilter.code];
    if (Object.keys(attributes).length) next.attributes = attributes;
    else delete next.attributes;
    if (selected.length) next.metroStations = selected;
    else delete next.metroStations;
    const targetRegion =
      regionCode ?? (selected.length || travel.minutes ? city : undefined);
    if (targetRegion && targetRegion !== next.regionCode) {
      next.regionCode = targetRegion;
      delete next.bounds;
      delete next.polygon;
    }
    dialog.current?.close();
    if (onApply) onApply(next);
    else {
      trackInteraction('search', 'filter_apply');
      window.location.assign(
        '/search?' +
          new URLSearchParams({ definition: encodeSearchDefinition(next) }),
      );
    }
  };

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      if (element?.open) element.close();
    };
  }, []);

  function toggle(name: string, color?: string) {
    setSelection((current) =>
      current.some((station) => station.name === name)
        ? current.filter((station) => station.name !== name)
        : [...current, { name, ...(color && { color }) }],
    );
  }

  const selectionPanel = (
    <section
      className={styles.selection}
      role="group"
      aria-labelledby={selectedTitle}
      data-empty={selection.length === 0}
    >
      <h3 id={selectedTitle}>Выбранные станции</h3>
      {selection.length ? (
        <ul className={styles.chips} role="list">
          {selection.map(({ name, color }) => {
            const lineColor = color ?? metroStationColor(catalogueRegion, name);
            return (
              <li key={name}>
                <button
                  type="button"
                  aria-label={'Убрать станцию «' + name + '»'}
                  data-colored={lineColor ? 'true' : undefined}
                  style={
                    lineColor
                      ? ({ '--chip-line': lineColor } as CSSProperties)
                      : undefined
                  }
                  onClick={() => toggle(name)}
                >
                  {name} <span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );

  const searchControls = (
    <div className={styles.controls}>
      <h2 className={styles.visuallyHidden} id={title}>
        Поиск по метро
      </h2>
      {!regionCode && !definition?.locality ? (
        <label className={styles.city}>
          <span className={styles.visuallyHidden}>Город</span>
          <select
            value={city}
            onChange={(event) => {
              setCity(event.target.value as City);
              setSelection([]);
              setQuery('');
              setTravel((current) => ({
                ...current,
                minutes: '',
                replaced: true,
              }));
            }}
          >
            {Object.entries(cities).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : city ? (
        <span className={styles.cityName}>{cities[city]}</span>
      ) : null}
      <div className={styles.station}>
        <label className={styles.visuallyHidden} htmlFor={input}>
          Найти станцию
        </label>
        <input
          id={input}
          type="search"
          placeholder="Найти станцию"
          maxLength={150}
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (matches[0]) {
                toggle(matches[0].name, matches[0].color);
                setQuery('');
              } else if (!city && query.trim()) {
                toggle(query.trim());
                setQuery('');
              }
            }
          }}
        />
        {matches.length > 0 && (
          <ul className={styles.suggestions} aria-label="Найденные станции">
            {matches.map(({ id, name, line, color }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected.includes(name)}
                  onClick={() => {
                    toggle(name, color);
                    setQuery('');
                  }}
                >
                  <span
                    className="metro-line-dot"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />{' '}
                  {name} · {line}
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.trim() &&
          !matches.length &&
          (city ? (
            <p className={styles.stationStatus} role="status">
              Станция не найдена
            </p>
          ) : (
            <button
              className={styles.stationStatus}
              type="button"
              onClick={() => {
                toggle(query.trim());
                setQuery('');
              }}
            >
              Выбрать «{query.trim()}»
            </button>
          ))}
      </div>
      <button
        className={styles.close}
        type="button"
        aria-label="Закрыть поиск по метро"
        onClick={() => dialog.current?.close()}
      >
        ×
      </button>
    </div>
  );

  return createPortal(
    <dialog
      className={styles.dialog}
      data-scheme={city ? 'true' : undefined}
      ref={dialog}
      aria-labelledby={title}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
    >
      <form onSubmit={submit} className={styles.layout}>
        {city ? (
          <div className={styles.body} data-scheme="true">
            <MetroStationDiagram
              regionCode={city}
              selected={selected}
              onToggle={toggle}
              sidebar={selectionPanel}
              searchControls={searchControls}
            />
          </div>
        ) : (
          <>
            {searchControls}
            {selected.length > 0 && selectionPanel}
          </>
        )}
        <div className={styles.footer}>
          <div className={styles.travelFilter}>
            <select
              aria-label="Как добраться до метро"
              value={travel.mode}
              onChange={(event) =>
                setTravel({
                  mode: event.target.value as TravelMode,
                  minutes: '',
                  replaced: true,
                })
              }
            >
              {Object.entries(travelModes).map(([mode, { label }]) => (
                <option key={mode} value={mode}>
                  {label}
                </option>
              ))}
            </select>
            <label>
              <input
                aria-label={timeFilter.limitLabel}
                type="number"
                step="1"
                min={minimum ?? 0}
                value={travel.minutes}
                onChange={(event) => {
                  const minutes = event.target.value;
                  setTravel((current) => ({ ...current, minutes }));
                }}
              />
              <span>мин</span>
            </label>
          </div>
          <button
            type="submit"
            className="primary"
            disabled={!definition && !selected.length && !travel.minutes}
          >
            Применить
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

export default function HomeMetroSearch(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="home-metro-action"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        По метро
      </button>
      {open && <MetroDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
