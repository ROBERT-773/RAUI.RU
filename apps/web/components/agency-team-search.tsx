'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { teamSearch } from '../lib/professional-team';
import s from '../app/professionals/directory.module.css';

const teamSection = '#agency-team';

export default function AgencyTeamSearch({
  href,
  filters,
  query,
  page,
}: {
  href: string;
  filters: Record<string, string>;
  query: string;
  page: number;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(query);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const issued = useRef(query);

  function searchHref(value: string) {
    const params = new URLSearchParams(filters);
    const next = teamSearch(value);
    if (next) params.set('teamQ', next);
    return href + (params.size ? '?' + params : '') + teamSection;
  }

  function cancelSearch() {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  }

  function show(value: string) {
    const next = teamSearch(value);
    if (next === query && next === issued.current && page === 1) return;
    issued.current = next;
    router.replace(searchHref(next), { scroll: false });
  }

  useEffect(() => {
    function restore() {
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
      const restored = teamSearch(
        new URL(window.location.href).searchParams.get('teamQ') ?? undefined,
      );
      issued.current = restored;
      setDraft(restored);
    }
    window.addEventListener('popstate', restore);
    return () => {
      if (pending.current) clearTimeout(pending.current);
      window.removeEventListener('popstate', restore);
    };
  }, []);

  return (
    <form
      className={s.teamSearch}
      action={href + teamSection}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        cancelSearch();
        show(draft);
      }}
    >
      {Object.entries(filters).map(([field, value]) => (
        <input key={field} type="hidden" name={field} value={value} />
      ))}
      <label>
        Найти в команде
        <input
          type="search"
          name="teamQ"
          placeholder="Имя или фамилия"
          maxLength={100}
          value={draft}
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            cancelSearch();
            pending.current = setTimeout(() => show(value), 300);
          }}
        />
      </label>
      <button type="submit">Найти</button>
      {(query || draft) && (
        <Link
          href={searchHref('')}
          scroll={false}
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            cancelSearch();
            setDraft('');
            show('');
          }}
        >
          Сбросить поиск
        </Link>
      )}
    </form>
  );
}
