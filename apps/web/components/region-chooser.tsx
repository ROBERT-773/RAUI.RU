'use client';
import { createPortal } from 'react-dom';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, Globe2, MapPin, Search, X } from 'lucide-react';
import type { RegionChoice, RegionOption } from '../lib/region-route';
import styles from './region-chooser.module.css';

type Place = RegionChoice & { name: string; parent?: string };
type Directory = Record<string, string[]>;
let cachedCities: Directory | undefined;
const country: Place = { code: '', name: 'Вся Россия' };
const federal = ['moscow', 'saint_petersburg'];
const popular = ['moscow_oblast', 'leningrad'];
const key = (place: RegionChoice) => place.code + '/' + (place.locality ?? '');
const normalize = (value: string) =>
  value
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .replace(/[-\s.,]+/gu, ' ')
    .trim();
const matches = (name: string, filter: string) =>
  normalize(name).includes(filter);

export default function RegionChooser({
  regions,
  current,
  onApply,
  onDismiss,
}: {
  regions: RegionOption[];
  current: RegionChoice;
  onApply: (next: RegionChoice) => void;
  onDismiss: () => void;
}) {
  const title = useId();
  const box = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<RegionChoice>(current);
  const [text, setText] = useState('');
  const [cities, setCities] = useState<Directory | undefined>(cachedCities);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const query = normalize(text);
  useLayoutEffect(() => {
    const dialog = box.current!;
    const viewport = window.visualViewport;
    function fit() {
      if (!viewport) return;
      dialog.dataset.compact = String(viewport.height < 440);
      dialog.style.setProperty('--sheet-height', viewport.height + 'px');
      dialog.style.setProperty('--sheet-top', viewport.offsetTop + 'px');
    }
    fit();
    dialog.showModal();
    // Do not open the soft keyboard before the user chooses to search.
    if (window.matchMedia?.('(min-width: 641px) and (pointer: fine)').matches)
      input.current?.focus();
    else dialog.focus({ preventScroll: true });
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      dialog.close();
    };
  }, []);
  useEffect(() => {
    if (cachedCities) return;
    const controller = new AbortController();
    fetch('/data/cities.json', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json() as Promise<{ cities: Directory }>;
      })
      .then((data) => {
        if (!data.cities || typeof data.cities !== 'object') throw Error();
        if (!controller.signal.aborted) {
          cachedCities = data.cities;
          setCities(data.cities);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  const groups = useMemo(() => {
    const order = (ids: string[]) =>
      ids.flatMap((id) => regions.filter((r) => r.code === id));
    const cityChoices: Place[] = order(federal);
    const other = regions
      .filter((r) => !federal.includes(r.code) && !popular.includes(r.code))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    if (!query) {
      const remembered = regions.find((r) => r.code === current.code);
      if (current.locality && remembered)
        cityChoices.unshift({
          code: current.code,
          locality: current.locality,
          name: current.locality,
          parent: remembered.name,
        });
      else if (remembered && other.includes(remembered)) {
        other.splice(other.indexOf(remembered), 1);
        other.unshift(remembered);
      }
      return [
        {
          caption: current.locality ? 'Города' : 'Популярные города',
          items: cityChoices,
        },
        { caption: 'Популярные регионы', items: order(popular) as Place[] },
        { caption: 'Остальные регионы', items: other as Place[] },
      ];
    }
    for (const region of regions) {
      for (const city of cities?.[region.code] ?? []) {
        if (matches(city, query))
          cityChoices.push({
            code: region.code,
            locality: city,
            name: city,
            parent: region.name,
          });
      }
    }
    const rank = (a: Place, b: Place) => {
      const score = (n: string) =>
        normalize(n) === query ? 0 : normalize(n).startsWith(query) ? 1 : 2;
      return (
        score(a.name) - score(b.name) || a.name.localeCompare(b.name, 'ru')
      );
    };
    const cityResults = cityChoices
      .filter(
        (c) =>
          matches(c.name, query) ||
          (query === 'спб' && c.code === 'saint_petersburg') ||
          (query === 'мск' && c.code === 'moscow'),
      )
      .sort(rank);
    const regional: Place[] = [...order(popular), ...other]
      .filter((r) => matches(r.name, query))
      .sort(rank);
    return [
      { caption: 'Города', items: cityResults },
      { caption: 'Области и регионы', items: regional },
    ];
  }, [query, regions, cities, current.code, current.locality]);
  const selectedName =
    selected.locality ||
    regions.find((r) => r.code === selected.code)?.name ||
    country.name;
  const showCountry = !query || matches(country.name, query);
  const noMatches = !showCountry && !groups.some((g) => g.items.length);
  function choose(place: Place) {
    setSelected(
      place.locality
        ? { code: place.code, locality: place.locality }
        : { code: place.code },
    );
    input.current?.blur();
  }
  function option(place: Place) {
    const active = key(selected) === key(place);
    return (
      <button
        type="button"
        className={styles.row}
        key={key(place)}
        aria-pressed={active}
        onClick={() => choose(place)}
      >
        {place === country && <Globe2 aria-hidden="true" size={19} />}
        <span>
          {place.name}
          {place.parent && <small>{place.parent}</small>}
        </span>
        {active && <Check size={19} aria-hidden="true" />}
      </button>
    );
  }
  function resetSearch(value: string) {
    setText(value);
    if (results.current) results.current.scrollTop = 0;
  }
  return createPortal(
    <dialog
      className={styles.sheet}
      ref={box}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className={styles.body}>
        <div className={styles.top}>
          <MapPin aria-hidden="true" size={22} />
          <h2 id={title}>Выбрать регион</h2>
          <button
            type="button"
            aria-label="Закрыть без изменений"
            onClick={onDismiss}
          >
            <X aria-hidden="true" size={21} />
          </button>
        </div>
        <div className={styles.filter}>
          <Search aria-hidden="true" size={19} />
          <input
            type="search"
            ref={input}
            placeholder="Город или регион"
            aria-label="Город или регион"
            autoComplete="off"
            maxLength={100}
            value={text}
            onChange={(event) => resetSearch(event.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                results.current?.querySelector('button')?.focus();
              }
              if (e.key === 'Enter' && query && !e.nativeEvent.isComposing) {
                e.preventDefault();
                results.current
                  ?.querySelector<HTMLButtonElement>('button[aria-pressed]')
                  ?.click();
              }
            }}
          />
          {text && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => {
                resetSearch('');
                input.current?.focus();
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>
        <div
          ref={results}
          className={styles.results}
          aria-label="Варианты выбора"
          role="group"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
            const nodes = Array.from(
              results.current!.querySelectorAll('button'),
            );
            const n = nodes.indexOf(e.target as HTMLButtonElement);
            e.preventDefault();
            if (n === 0 && e.key === 'ArrowUp') input.current?.focus();
            else nodes[n + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
          }}
        >
          {showCountry && option(country)}
          {groups.map(
            (group) =>
              group.items.length > 0 && (
                <section aria-label={group.caption} key={group.caption}>
                  <h3>{group.caption}</h3>
                  {group.items.map(option)}
                </section>
              ),
          )}
          {query && failed && (
            <div className={styles.empty} role="status">
              Не удалось загрузить список городов.
              <button
                type="button"
                onClick={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                Повторить
              </button>
            </div>
          )}
          {noMatches && !failed && (
            <div className={styles.empty} role="status">
              {cities
                ? 'Ничего не найдено. Проверьте название.'
                : 'Ищем города…'}
            </div>
          )}
        </div>
        <div className={styles.bar}>
          <div className={styles.current} aria-live="polite">
            <span>Выбрано</span>
            <strong>{selectedName}</strong>
          </div>
          <button
            type="button"
            className={styles.submit}
            onClick={() => onApply(selected)}
          >
            Применить
          </button>
          <button type="button" className={styles.cancel} onClick={onDismiss}>
            Отмена
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
