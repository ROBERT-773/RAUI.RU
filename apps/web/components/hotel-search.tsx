'use client';

import { trackInteraction } from '../lib/analytics';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import styles from '../app/hotels/hotels.module.css';
import {
  hotelQueryLimit,
  indexHotelSuggestions,
  normalizeHotelQuery,
  suggestHotels,
  type HotelSearchEntry,
  type HotelSuggestion,
} from '../lib/hotel-query';

const groups = [
  ['city', 'Города'],
  ['hotel', 'Отели'],
  ['address', 'Адреса'],
] as const;

export default function HotelSearch({
  action,
  initialQuery,
  entries,
}: {
  action: string;
  initialQuery: string;
  entries: readonly HotelSearchEntry[];
}) {
  const router = useRouter();
  const inputId = useId();
  const listId = inputId + '-suggestions';
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const index = useMemo(() => indexHotelSuggestions(entries), [entries]);
  const suggestions = useMemo(
    () => suggestHotels(index, query, action),
    [index, query, action],
  );
  const showResults = open && normalizeHotelQuery(query).length >= 2;
  const expanded = showResults && suggestions.length > 0;
  const activeId = expanded && active >= 0 ? listId + '-' + active : undefined;

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function select(suggestion: HotelSuggestion) {
    close();
    if (suggestion.kind === 'city') setQuery('');
    if (suggestion.kind === 'address') setQuery(suggestion.query);
    trackInteraction('search', 'search_submit');
    router.push(suggestion.href);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && showResults) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && expanded && suggestions[active]) {
      event.preventDefault();
      select(suggestions[active]);
    } else if (
      suggestions.length &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      setOpen(true);
      setActive((previous) =>
        event.key === 'ArrowDown'
          ? Math.min(previous + 1, suggestions.length - 1)
          : previous < 0
            ? suggestions.length - 1
            : Math.max(previous - 1, 0),
      );
    }
  }

  return (
    <form
      action={action}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        close();
        trackInteraction('search', 'search_submit');
        router.push(action + '?' + new URLSearchParams({ q: query }));
      }}
      role="search"
      aria-label="Поиск отелей"
      className={styles.search}
    >
      <label htmlFor={inputId}>Город, отель или адрес</label>
      <div className={styles.searchRow}>
        <div className={styles.searchField}>
          <input
            id={inputId}
            name="q"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-activedescendant={activeId}
            autoComplete="off"
            maxLength={hotelQueryLimit}
            value={query}
            placeholder="Например, Казань или Невский проспект"
            onFocus={() => setOpen(true)}
            onBlur={close}
            onKeyDown={onKeyDown}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
          />
          {expanded && (
            <div
              id={listId}
              role="listbox"
              aria-label="Подсказки поиска"
              className={styles.suggestions}
            >
              {groups.map(([kind, label]) => {
                if (!suggestions.some((suggestion) => suggestion.kind === kind))
                  return null;
                return (
                  <div
                    key={kind}
                    role="group"
                    aria-labelledby={listId + '-' + kind}
                  >
                    <p
                      className={styles.suggestionGroup}
                      id={listId + '-' + kind}
                    >
                      {label}
                    </p>
                    {suggestions.map((suggestion, index) =>
                      suggestion.kind === kind ? (
                        <div
                          key={suggestion.href}
                          id={listId + '-' + index}
                          role="option"
                          aria-selected={index === active}
                          className={styles.suggestion}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => select(suggestion)}
                        >
                          <span>{suggestion.label}</span>
                          {suggestion.detail && (
                            <small>{suggestion.detail}</small>
                          )}
                        </div>
                      ) : null,
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {showResults && !expanded && (
            <p role="status" className={styles.suggestionsEmpty}>
              Подсказок нет. Попробуйте другое название или адрес.
            </p>
          )}
        </div>
        <button type="submit">Найти</button>
      </div>
    </form>
  );
}
