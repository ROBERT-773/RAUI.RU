import type { SearchDefinition } from '@raui/types/product';
import { type RefObject, useEffect, useId, useState } from 'react';
import { api } from '../lib/client';
import styles from './search-map-results.module.css';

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
  onSelect,
}: {
  queryInput: RefObject<HTMLInputElement | null>;
  definition: SearchDefinition;
  onSelect: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<string[]>([]);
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
      try {
        const addresses = await api<{ formatted: string }[]>(
          'v1/geo/catalogue-addresses?' + params,
          'GET',
          undefined,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const names = addresses
          .map(({ formatted }) => formatted.trim())
          .filter((name) => name.length > 0 && name.length <= 200);
        setItems([...new Set(names)].slice(0, 5));
      } catch {
        // Suggestions are optional. The ordinary text search must keep working.
        if (!controller.signal.aborted) setItems([]);
      }
    }, 270);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, regionCode, locality]);

  function select(address: string) {
    const input = queryInput.current;
    if (!input) return;
    applyAddress(input, address);
    reset();
    onSelect();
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
              key={address}
              id={id + '-' + index}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(address)}
            >
              {address}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
