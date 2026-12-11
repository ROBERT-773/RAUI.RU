'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { PublicAgency } from '../../lib/professional-directory';
import styles from './directory.module.css';

type AgencyPage = { items: PublicAgency[]; hasMore: boolean };
type Lookup = AgencyPage & {
  query: string;
  page: number;
  retry: number;
  failed: boolean;
};

function AgencyOptions({
  id,
  selectedId,
  onChoose,
}: {
  id: string;
  selectedId: string | undefined;
  onChoose: (agency: PublicAgency | null) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [lookup, setLookup] = useState<Lookup>();
  const query = input.trim();
  const result = lookup?.query === query ? lookup : undefined;
  const pending = result?.page !== page || result.retry !== retry;
  const canLoad = Boolean(result?.failed || result?.hasMore);

  useEffect(() => search.current?.focus(), []);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query, page: String(page) });
    const timer = window.setTimeout(
      async () => {
        try {
          const response = await fetch(
            '/api/v1/search/professional-agency-options?' + params,
            {
              signal: controller.signal,
              credentials: 'omit',
              cache: 'no-store',
            },
          );
          if (!response.ok) throw new Error('Agency lookup failed');
          const next = (await response.json()) as AgencyPage;
          if (controller.signal.aborted) return;
          setLookup((previous) => {
            const existing =
              page > 1 && previous?.query === query ? previous.items : [];
            const ids = new Set(existing.map(({ id }) => id));
            return {
              query,
              page,
              retry,
              failed: false,
              hasMore: next.hasMore,
              items: [
                ...existing,
                ...next.items.filter(({ id }) => !ids.has(id)),
              ],
            };
          });
        } catch {
          if (controller.signal.aborted) return;
          setLookup((previous) => ({
            query,
            page,
            retry,
            failed: true,
            hasMore: false,
            items: page > 1 && previous?.query === query ? previous.items : [],
          }));
        }
      },
      query && page === 1 ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [page, query, retry]);

  return (
    <div id={id} className={styles.agencyOptions}>
      <label>
        Найти агентство
        <input
          ref={search}
          type="search"
          placeholder="Название агентства"
          maxLength={120}
          value={input}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing)
              event.preventDefault();
          }}
          onChange={(event) => {
            setInput(event.currentTarget.value);
            if (query !== event.currentTarget.value.trim()) {
              setLookup(undefined);
              setPage(1);
              setRetry(0);
            }
          }}
        />
      </label>
      <button
        type="button"
        aria-pressed={!selectedId}
        onClick={() => onChoose(null)}
      >
        Любое агентство
      </button>
      <ul className={styles.agencyChoices}>
        {result?.items.map((agency) => (
          <li key={agency.id}>
            <button
              type="button"
              aria-pressed={agency.id === selectedId}
              onClick={() => onChoose(agency)}
            >
              {agency.name}
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.agencyState} role="status">
        {pending
          ? 'Загружаем агентства…'
          : result.failed
            ? 'Не удалось загрузить агентства.'
            : result.items.length === 0
              ? 'Подходящих агентств нет.'
              : ''}
      </p>
      {(canLoad || page > 1 || retry > 0) && (
        <button
          type="button"
          aria-disabled={pending || !canLoad}
          onClick={() => {
            if (pending) return;
            if (result.failed) setRetry(retry + 1);
            else if (result.hasMore) setPage(page + 1);
          }}
        >
          {result?.failed
            ? 'Повторить'
            : result?.hasMore
              ? 'Ещё агентства'
              : 'Все агентства загружены'}
        </button>
      )}
    </div>
  );
}

export default function DirectoryAgencyFilter({
  appliedId,
  appliedAgency,
}: {
  appliedId?: string | undefined;
  appliedAgency?: PublicAgency | null | undefined;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<PublicAgency | null>();
  const selected = choice === undefined ? appliedId : choice?.id;
  const name = choice === undefined ? appliedAgency?.name : choice?.name;
  const label = name ?? (selected ? 'Агентство недоступно' : 'Любое агентство');
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <div
      className={styles.agencyField}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        close();
      }}
    >
      <span className={styles.agencyLabel} id={id + '-label'}>
        Агентство
      </span>
      {selected && <input type="hidden" name="agency" value={selected} />}
      <button
        className={styles.agencyTrigger}
        type="button"
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? id + '-options' : undefined}
        aria-labelledby={id + '-label ' + id + '-selection'}
        onClick={() => setOpen(!open)}
      >
        <span id={id + '-selection'}>{label}</span>
      </button>
      {open && (
        <AgencyOptions
          id={id + '-options'}
          selectedId={selected}
          onChoose={(agency) => {
            setChoice(agency);
            close();
          }}
        />
      )}
    </div>
  );
}
