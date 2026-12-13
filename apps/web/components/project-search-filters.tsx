'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/client';

type Project = {
  id: string;
  name: string;
  locality?: string | null;
  regionCode: string | null;
  developerName?: string | null;
};

export function supportsProjectFilters(deal?: string, category?: string) {
  return (
    deal === 'sale' &&
    (!category || ['apartment', 'secondary', 'new_build'].includes(category))
  );
}

function nameOf(project: Project) {
  return [
    project.name,
    project.locality || project.regionCode,
    project.developerName,
  ]
    .filter(Boolean)
    .join(' · ');
}

function ProjectInput({
  kind,
  value,
  regionCode,
  developerId,
  onSelect,
}: {
  kind: 'developer' | 'complex';
  value: string;
  regionCode?: string | undefined;
  developerId?: string | undefined;
  onSelect: (id: string) => void;
}) {
  const label = kind === 'developer' ? 'Застройщик' : 'ЖК';
  const field = useId();
  const search = useRef<HTMLInputElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const choices = useRef<HTMLUListElement>(null);
  const moveFocus = useRef(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(false);
  const [picked, setPicked] = useState<Project>();
  const [result, setResult] = useState<{
    key: string;
    items: Project[];
    failed?: boolean;
  }>();
  const params = new URLSearchParams({ kind });
  if (regionCode) params.set('regionCode', regionCode);
  if (developerId) params.set('developerId', developerId);
  if (value) params.set('id', value);
  else params.set('q', query.trim());
  const key = params.toString();
  const selectedLocally = Boolean(value && picked?.id === value);
  const lookup = value ? !selectedLocally : active && query.trim().length >= 2;
  const current = lookup && result?.key === key ? result : undefined;
  const selected = selectedLocally
    ? picked
    : current?.items.find(({ id }) => id === value);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (value ? clear.current : search.current)?.focus();
  }, [value]);

  useEffect(() => {
    if (!lookup) return;
    let active = true;
    const timer = window.setTimeout(
      () => {
        void api<{ items: Project[] }>('v1/search/projects?' + key)
          .then(({ items }) => {
            if (active) setResult({ key, items });
          })
          .catch(() => {
            if (active) setResult({ key, items: [], failed: true });
          });
      },
      value ? 0 : 175,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key, lookup, value]);

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setActive(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && active) {
          search.current?.focus();
          setActive(false);
        }
      }}
    >
      <input
        type="hidden"
        name={kind === 'developer' ? 'developerId' : 'complexId'}
        value={value}
      />
      {value ? (
        <>
          <strong>{label}</strong>
          <p>
            {selected
              ? nameOf(selected)
              : current
                ? 'Выбранное значение недоступно.'
                : 'Уточняем название…'}
          </p>
          <button
            type="button"
            ref={clear}
            onClick={() => {
              moveFocus.current = true;
              onSelect('');
            }}
          >
            {kind === 'developer' ? 'Очистить застройщика' : 'Очистить ЖК'}
          </button>
        </>
      ) : (
        <>
          <label htmlFor={field}>{label}</label>
          <input
            id={field}
            ref={search}
            value={query}
            autoComplete="off"
            placeholder="От двух букв"
            maxLength={100}
            onFocus={() => setActive(true)}
            onChange={(event) => {
              event.stopPropagation();
              setQuery(event.target.value);
              setActive(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'Enter') {
                event.preventDefault();
                choices.current?.querySelector('button')?.focus();
              }
            }}
          />
          {current?.items.length ? (
            <ul
              className="metro-suggestions"
              ref={choices}
              aria-label={'Варианты: ' + label}
            >
              {current.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseDown={(event) => {
                      // Keep the input focused without suppressing WebKit's click after a tap.
                      if (event.button === 0) event.preventDefault();
                    }}
                    onClick={() => {
                      moveFocus.current = true;
                      setPicked(item);
                      setQuery('');
                      setActive(false);
                      onSelect(item.id);
                    }}
                  >
                    {nameOf(item)}
                  </button>
                </li>
              ))}
            </ul>
          ) : current ? (
            <p role="status">
              {current.failed
                ? 'Не удалось загрузить подсказки.'
                : 'Совпадений нет.'}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function ProjectSearchFilters({
  developerId = '',
  complexId = '',
  regionCode,
  onChange,
}: {
  developerId?: string | undefined;
  complexId?: string | undefined;
  regionCode?: string | undefined;
  onChange?: (() => void) | undefined;
}) {
  const [selection, setSelection] = useState({ developerId, complexId });
  const container = useRef<HTMLFieldSetElement>(null);
  const [resetRevision, setResetRevision] = useState(0);
  useEffect(() => {
    const form = container.current?.form;
    if (!form) return;
    function reset() {
      setSelection({ developerId: '', complexId: '' });
      setResetRevision((previous) => previous + 1);
    }
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, []);
  return (
    <fieldset className="search-filter-section" ref={container}>
      <legend>Застройщик и ЖК</legend>
      <div className="section-fields">
        <ProjectInput
          key={'developer:' + resetRevision}
          kind="developer"
          value={selection.developerId}
          regionCode={regionCode}
          onSelect={(id) => {
            setSelection({ developerId: id, complexId: '' });
            onChange?.();
          }}
        />
        <ProjectInput
          key={['complex', resetRevision, selection.developerId].join(':')}
          kind="complex"
          value={selection.complexId}
          regionCode={regionCode}
          developerId={selection.developerId || undefined}
          onSelect={(id) => {
            setSelection({ ...selection, complexId: id });
            onChange?.();
          }}
        />
      </div>
    </fieldset>
  );
}
