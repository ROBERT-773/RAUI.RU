'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/client';
import { metroSuggestions } from '../lib/metro-catalog';
import styles from './home-search-autocomplete.module.css';

type Choice = { label: string; regionCode?: string | undefined };
export type HomeSearchChoice =
  | (Choice & { kind: 'district'; locality: string; regionCode: string })
  | (Choice & { kind: 'metro'; line?: string | undefined })
  | (Choice & { kind: 'complex'; id: string; locality?: string | undefined });

const groups = [
  { kind: 'district', label: 'Районы' },
  { kind: 'metro', label: 'Метро и МЦД' },
  { kind: 'complex', label: 'Жилые комплексы' },
] as const;
const labels = { district: 'Район', metro: 'Станция', complex: 'ЖК' };
const metroRegions: Record<string, string> = {
  moscow: 'Москва',
  moscow_oblast: 'Московская область',
  saint_petersburg: 'Санкт-Петербург',
};

function valueKey(choice: HomeSearchChoice) {
  return choice.kind === 'complex'
    ? `complex:${choice.id}`
    : JSON.stringify([
        choice.kind,
        choice.label.toLocaleLowerCase('ru').replaceAll('ё', 'е'),
        choice.regionCode,
        choice.kind === 'district' ? choice.locality : '',
      ]);
}

function request<T>(path: string, kind: string, q: string, region?: string) {
  const params = new URLSearchParams({ kind, q });
  if (region) params.set('regionCode', region);
  return api<{ items: T[] }>(`${path}?${params}`);
}

async function lookup(
  q: string,
  region: string | undefined,
  allowComplex: boolean,
) {
  const metro: HomeSearchChoice[] = metroSuggestions(
    region,
    undefined,
    q,
    true,
  ).map(({ name, line, regionCode }) => ({
    kind: 'metro',
    label: name,
    line,
    regionCode,
  }));
  const responses = await Promise.allSettled([
    region
      ? request<{ district: string; locality: string; regionCode: string }>(
          'v1/search/locations',
          'district',
          q,
          region,
        )
      : undefined,
    metro.length === 0
      ? request<string>('v1/search/locations', 'metro', q, region)
      : undefined,
    allowComplex
      ? request<{
          id: string;
          name: string;
          locality?: string | null;
          regionCode?: string | null;
        }>('v1/search/projects', 'complex', q, region)
      : undefined,
  ] as const);
  const [districts, otherMetro, complexes] = responses;
  const districtsChoices: HomeSearchChoice[] =
    (districts.status === 'fulfilled' ? districts.value?.items : [])
      ?.filter(({ regionCode }) => regionCode === region)
      .map(({ district, locality, regionCode }) => ({
        kind: 'district',
        label: district,
        locality,
        regionCode,
      })) ?? [];
  const metroChoices: HomeSearchChoice[] =
    (otherMetro.status === 'fulfilled' ? otherMetro.value?.items : [])?.map(
      (label) => ({ kind: 'metro', label, regionCode: region }),
    ) ?? [];
  const complexChoices: HomeSearchChoice[] =
    (complexes.status === 'fulfilled' ? complexes.value?.items : [])
      ?.filter(
        (item) => !region || !item.regionCode || region === item.regionCode,
      )
      .map(({ id, name, locality, regionCode }) => ({
        kind: 'complex',
        label: name,
        id,
        locality: locality ?? undefined,
        regionCode: regionCode ?? undefined,
      })) ?? [];
  const distinct = new Map<string, HomeSearchChoice>();
  for (const choices of [
    districtsChoices,
    [...metro, ...metroChoices],
    complexChoices,
  ]) {
    const distinctGroup = new Map<string, HomeSearchChoice>();
    for (const choice of choices) {
      const key = valueKey(choice);
      if (!distinctGroup.has(key)) distinctGroup.set(key, choice);
    }
    for (const [key, choice] of [...distinctGroup].slice(0, 4))
      distinct.set(key, choice);
  }
  return {
    items: [...distinct.values()],
    degraded: responses.some((response) => response.status === 'rejected'),
  };
}

function popupPosition(input: HTMLInputElement): CSSProperties {
  const box = input.getBoundingClientRect();
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  const below = viewportHeight - box.bottom - 8;
  const above = box.top - 8;
  const opensBelow = below >= 220 || below >= above;
  const width = Math.min(Math.max(box.width, 300), window.innerWidth - 24);

  return {
    left: Math.max(12, Math.min(box.left, window.innerWidth - width - 12)),
    width,
    maxHeight: Math.min(352, Math.max(96, opensBelow ? below : above)),
    ...(opensBelow
      ? { top: box.bottom + 5 }
      : { bottom: window.innerHeight - box.top + 5 }),
  };
}

export default function HomeSearchAutocomplete({
  value,
  onChange,
  regionCode,
  allowComplex = true,
  name,
  id,
}: {
  value: string;
  onChange: (value: string, choice?: HomeSearchChoice) => void;
  regionCode?: string | undefined;
  allowComplex?: boolean | undefined;
  name?: string;
  id?: string;
}) {
  const autoId = useId();
  const listId = autoId + '-locations';
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState<CSSProperties>();
  const [response, setResponse] = useState<
    Awaited<ReturnType<typeof lookup>> & { key: string }
  >();
  const term = value
    .trim()
    .replace(/[\p{Cc}]/gu, '')
    .slice(0, 100);
  const key = JSON.stringify([term, regionCode, allowComplex]);
  const expanded = open && term.length >= 2;
  const current = response?.key === key ? response : undefined;
  const items = current?.items ?? [];
  const activeOption = items[active];

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void lookup(term, regionCode, allowComplex)
        .then((result) => {
          if (active) setResponse({ key, ...result });
        })
        .catch(() => {
          if (active) setResponse({ key, items: [], degraded: true });
        });
    }, 270);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [expanded, key, term, regionCode, allowComplex]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!expanded || !input) return;
    const sync = () => setPosition(popupPosition(input));
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, { passive: true });
    window.visualViewport?.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync);
      window.visualViewport?.removeEventListener('resize', sync);
    };
  }, [expanded]);

  function dismiss() {
    setOpen(false);
    setActive(-1);
  }

  function select(choice: HomeSearchChoice) {
    onChange(choice.label, choice);
    dismiss();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === 'Enter' && expanded && activeOption) {
      event.preventDefault();
      select(activeOption);
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && items.length) {
      event.preventDefault();
      const next =
        event.key === 'ArrowDown'
          ? (active + 1) % items.length
          : (active < 1 ? items.length : active) - 1;
      setOpen(true);
      setActive(next);
      requestAnimationFrame(() => {
        const options = popupRef.current?.querySelectorAll('[role="option"]');
        options?.[next]?.scrollIntoView?.({ block: 'nearest' });
      });
    }
  }

  return (
    <div className={styles.root}>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="search"
        role="combobox"
        aria-label="Город, ЖК, район, метро или адрес"
        aria-autocomplete="list"
        aria-controls={expanded && position ? listId : undefined}
        aria-expanded={expanded && Boolean(position)}
        aria-activedescendant={
          expanded && activeOption ? `${listId}-${active}` : undefined
        }
        placeholder="Адрес, метро или ЖК"
        autoComplete="off"
        maxLength={200}
        value={value}
        onChange={(event) => {
          onChange(event.currentTarget.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={(event) => {
          if (!popupRef.current?.contains(event.relatedTarget)) dismiss();
        }}
        onKeyDown={onKeyDown}
      />
      {expanded &&
        position &&
        createPortal(
          <div ref={popupRef} className={styles.popup} style={position}>
            <div role="listbox" id={listId} aria-label="Подсказки мест">
              {groups.map(({ kind, label }) => {
                const matches = items.filter((choice) => choice.kind === kind);
                if (!matches.length) return null;
                return (
                  <div
                    key={kind}
                    role="group"
                    aria-label={label}
                    className={styles.group}
                  >
                    <p aria-hidden="true">{label}</p>
                    {matches.map((choice) => {
                      const index = items.indexOf(choice);
                      const detail =
                        choice.kind === 'metro'
                          ? [
                              choice.line,
                              !regionCode &&
                                choice.regionCode &&
                                metroRegions[choice.regionCode],
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : choice.locality;
                      return (
                        <button
                          key={valueKey(choice)}
                          id={`${listId}-${index}`}
                          type="button"
                          role="option"
                          aria-label={
                            detail ? `${choice.label}, ${detail}` : choice.label
                          }
                          tabIndex={-1}
                          aria-selected={index === active}
                          className={styles.option}
                          data-kind={kind}
                          onPointerDown={(event) => event.preventDefault()}
                          onClick={() => select(choice)}
                        >
                          <span className={styles.tag} aria-hidden="true">
                            {labels[kind]}
                          </span>
                          <span className={styles.place}>
                            <strong>{choice.label}</strong>
                            {detail && <small>{detail}</small>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {!items.length && (
              <p className={styles.message} role="status">
                {!current
                  ? 'Ищем места…'
                  : current.degraded
                    ? 'Подсказки временно недоступны. Можно искать по введённому тексту.'
                    : 'Нет подсказок. Можно искать по введённому тексту.'}
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
