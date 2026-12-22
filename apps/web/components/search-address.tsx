import type { SearchDefinition } from '@raui/types/product';
import { type RefObject, useEffect, useId, useState } from 'react';
import { api } from '../lib/client';
import type { RegionOption, RegionChoice } from '../lib/region-route';
import styles from './search-map-results.module.css';

type Suggestion = { text: string; value: string; city?: RegionChoice };
const fold = (text: string) =>
  text.toLocaleLowerCase('ru').replaceAll('ё', 'е');

async function matchingCities(
  term: string,
  regions: RegionOption[],
): Promise<Suggestion[]> {
  if (!regions.length || !/^[а-яё -]+$/iu.test(term)) return [];
  const directory = await import('../public/data/cities.json');
  const names: Record<string, string[]> = directory.default.cities;
  const prefix = fold(term);
  const options = regions.flatMap(({ code, name }) => {
    const federal = code === 'moscow' || code === 'saint_petersburg';
    const cities = federal ? [name] : (names[code] ?? []);
    return cities
      .filter((city) => fold(city).startsWith(prefix))
      .map((city) => ({
        value: city,
        text: federal
          ? city + ' · город федерального значения'
          : city + ' · город, ' + name,
        city: federal ? { code } : { code, locality: city },
        exact: fold(city) === prefix,
      }));
  });
  return options
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) || a.text.localeCompare(b.text, 'ru'),
    )
    .slice(0, 3);
}

function applyAddress(input: HTMLInputElement, address: string) {
  // Update React's input value tracker too, so pasting the previous term
  // over the selected address triggers a fresh lookup.
  input.value = address;
  input.setSelectionRange(address.length, address.length);
  input.focus({ preventScroll: true });
}

export default function SearchAddress({
  queryInput,
  definition: { q, regionCode, locality },
  regions,
  onSelect,
}: {
  queryInput: RefObject<HTMLInputElement | null>;
  definition: SearchDefinition;
  regions?: RegionOption[] | undefined;
  onSelect: (city?: RegionChoice) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);

  function reset(value = '') {
    setItems([]);
    setActive(-1);
    setQuery(value);
  }

  useEffect(() => {
    const term = query.trim();
    if (term.length < 3 || term.length > 150) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ q: term });
      if (regionCode) params.set('regionCode', regionCode);
      if (locality && locality.length <= 100) params.set('locality', locality);
      const [cities, addresses] = await Promise.all([
        matchingCities(term, regions ?? []).catch(() => []),
        api<{ formatted: string }[]>(
          'v1/geo/catalogue-addresses?' + params,
          'GET',
          undefined,
          { signal: controller.signal },
        )
          .then((rows) =>
            rows
              .map(({ formatted }) => formatted.trim())
              .filter((name) => name.length > 0 && name.length <= 200),
          )
          .catch(() => []),
      ]);
      if (controller.signal.aborted) return;
      const names = [...new Set(addresses)].map((text) => ({
        text,
        value: text,
      }));
      setItems([...cities, ...names].slice(0, 5));
    }, 270);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, regionCode, locality, regions]);

  function select(address: Suggestion) {
    const input = queryInput.current;
    if (!input) return;
    applyAddress(input, address.value);
    reset();
    onSelect(address.city);
  }

  return (
    <>
      <label className="search-query">
        <span className={styles.visuallyHidden}>Поиск</span>
        <input
          ref={queryInput}
          name="q"
          role="combobox"
          defaultValue={q}
          placeholder="Квартира, район, адрес"
          maxLength={200}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={items.length > 0}
          aria-controls={items.length ? id : undefined}
          aria-activedescendant={active >= 0 ? id + '-' + active : undefined}
          onChange={(event) => reset(event.currentTarget.value)}
          onBlur={() => reset()}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              reset();
            }
            if (event.key === 'Enter') {
              const selected = items[active];
              if (selected) {
                event.preventDefault();
                select(selected);
              } else reset();
            }
            if (
              !items.length ||
              (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
            )
              return;
            event.preventDefault();
            const next =
              event.key === 'ArrowDown'
                ? (active + 1) % items.length
                : active <= 0
                  ? items.length - 1
                  : active - 1;
            setActive(next);
            document
              .getElementById(id + '-' + next)
              ?.scrollIntoView?.({ block: 'nearest' });
          }}
        />
      </label>
      {items.length > 0 && (
        <ul
          className={styles.addressList}
          id={id}
          role="listbox"
          aria-label="Адреса"
        >
          {items.map((address, index) => (
            <li
              key={address.text}
              id={id + '-' + index}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(address)}
            >
              {address.text}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
