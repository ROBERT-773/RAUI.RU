'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { SearchDefinition } from '@raui/types/product';
import { encodeSearchDefinition } from '../lib/search-url-definition';
import { metroSuggestions } from '../lib/metro-catalog';
import MetroStationDiagram from './metro-station-diagram';
import styles from './metro-search.module.css';

const cities = {
  moscow: 'Москва',
  saint_petersburg: 'Санкт-Петербург',
} as const;
type City = keyof typeof cities;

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
  const [city, setCity] = useState(() =>
    schemeCity(regionCode, definition?.locality),
  );
  const legacy = definition?.attributes?.metro;
  const [selected, setSelected] = useState<string[]>(() => [
    ...new Set(
      Array.isArray(definition?.metroStations)
        ? definition.metroStations.filter((name) => typeof name === 'string')
        : typeof legacy === 'string' && legacy
          ? [legacy]
          : [],
    ),
  ]);
  const [query, setQuery] = useState('');
  const savedWalk = definition?.attributes?.metro_walk_minutes;
  const minimum = typeof savedWalk === 'object' ? savedWalk.min : undefined;
  const [minutes, setMinutes] = useState(
    String(typeof savedWalk === 'object' ? (savedWalk.max ?? '') : ''),
  );
  const matches =
    query.trim() && city ? metroSuggestions(city, undefined, query) : [];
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
    if (minutes || minimum !== undefined)
      attributes.metro_walk_minutes = {
        ...(minimum !== undefined && { min: minimum }),
        ...(minutes && { max: Number(minutes) }),
      };
    else delete attributes.metro_walk_minutes;
    if (Object.keys(attributes).length) next.attributes = attributes;
    else delete next.attributes;
    if (selected.length) next.metroStations = selected;
    else delete next.metroStations;
    const targetRegion =
      regionCode ?? (selected.length || minutes ? city : undefined);
    if (targetRegion && targetRegion !== next.regionCode) {
      next.regionCode = targetRegion;
      delete next.bounds;
      delete next.polygon;
    }
    dialog.current?.close();
    if (onApply) onApply(next);
    else
      window.location.assign(
        '/search?' +
          new URLSearchParams({ definition: encodeSearchDefinition(next) }),
      );
  };

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      if (element?.open) element.close();
    };
  }, []);

  function toggle(name: string) {
    setSelected((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  }

  return createPortal(
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-labelledby={title}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
    >
      <form onSubmit={submit} className={styles.layout}>
        <div className={styles.head}>
          <h2 id={title}>Поиск по метро</h2>
          <button
            type="button"
            aria-label="Закрыть поиск по метро"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        <div className={styles.body}>
          {!regionCode && !definition?.locality && (
            <label>
              Город
              <select
                value={city}
                onChange={(event) => {
                  setCity(event.target.value as City);
                  setSelected([]);
                  setQuery('');
                }}
              >
                {Object.entries(cities).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label htmlFor={input}>Найти станцию</label>
          <input
            id={input}
            type="search"
            maxLength={150}
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (matches[0]) {
                  toggle(matches[0].name);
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
                      toggle(name);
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
              <p role="status">Станция не найдена</p>
            ) : (
              <button
                type="button"
                onClick={() => {
                  toggle(query.trim());
                  setQuery('');
                }}
              >
                Выбрать «{query.trim()}»
              </button>
            ))}
          {selected.length > 0 && (
            <div
              className={styles.chips}
              role="group"
              aria-label="Выбранные станции"
            >
              {selected.map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-label={'Убрать станцию «' + name + '»'}
                  onClick={() => toggle(name)}
                >
                  {name} <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}
          {city && (
            <MetroStationDiagram
              regionCode={city}
              selected={selected}
              onToggle={toggle}
            />
          )}
        </div>
        <div className={styles.footer}>
          <label>
            Пешком до метро, не более (мин)
            <input
              type="number"
              step="1"
              min={minimum ?? 0}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={!definition && !selected.length && !minutes}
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
