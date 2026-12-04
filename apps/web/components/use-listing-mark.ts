'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';
import { feedbackIdentityEvent } from '../lib/feedback-draft';

type OwnerMetrics = { favorites: number; contactReveals: number };
type Mark = {
  ownerMetrics?: OwnerMetrics | null;
  id: string;
  favorite: boolean;
  note: string | null;
};
const changedEvent = 'raui-favorite-changed';
const storageKey = 'raui_favorite_changed';
type MarkResult = { row: Mark | undefined; available: boolean };
type ResolveMark = (result: MarkResult) => void;
const pending = new Map<string, ResolveMark[]>();

async function fetchBatch(entries: [string, ResolveMark[]][]) {
  const ids = entries.map(([id]) => id);
  let rows: Mark[] = [];
  let available = false;
  try {
    const result = await api<Mark[]>(
      'v1/account/listing-marks?ids=' + encodeURIComponent(ids.join(',')),
    );
    if (Array.isArray(result)) {
      rows = result;
      available = true;
    }
  } catch (error) {
    available =
      error instanceof Error && 'status' in error && error.status === 401;
  }
  for (const [id, listeners] of entries) {
    const row = rows.find((item) => item.id === id);
    for (const resolve of listeners) resolve({ row, available });
  }
}

function loadMark(id: string) {
  if (!pending.size)
    queueMicrotask(() => {
      const entries = [...pending];
      pending.clear();
      for (let i = 0; i < entries.length; i += 100)
        void fetchBatch(entries.slice(i, i + 100));
    });
  return new Promise<MarkResult>((resolve) => {
    const listeners = pending.get(id);
    if (listeners) listeners.push(resolve);
    else pending.set(id, [resolve]);
  });
}

export function publishFavorite(id: string, favorite: boolean) {
  window.dispatchEvent(
    new CustomEvent(changedEvent, { detail: { id, favorite } }),
  );
  try {
    localStorage.setItem(storageKey, crypto.randomUUID());
  } catch {
    /* Storage may be disabled. */
  }
}

export function useListingMark(id: string | undefined) {
  const [favorite, setFavorite] = useState(false);
  const [note, setNote] = useState('');
  const [ownership, setOwnership] = useState<{
    id: string;
    metrics: OwnerMetrics | null;
    available: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [actor, setActor] = useState(0);
  const identity = useRef(0);
  useEffect(() => {
    if (!id) return;
    const listingId = id;
    const identityEpoch = identity;
    let read = 0;
    let mutations = 0;
    function refresh() {
      const currentRead = ++read;
      const before = mutations;
      void loadMark(listingId).then(({ row, available }) => {
        if (read !== currentRead) return;
        if (before === mutations) setFavorite(Boolean(row?.favorite));
        setNote(row?.note ?? '');
        setOwnership({
          id: listingId,
          metrics: row?.ownerMetrics ?? null,
          available,
        });
      });
    }
    function changedIdentity() {
      setActor(++identity.current);
      setOwnership(null);
      setFavorite(false);
      setNote('');
      refresh();
    }
    function change(event: Event) {
      const data = (event as CustomEvent<Pick<Mark, 'id' | 'favorite'>>).detail;
      if (data.id !== id) return;
      mutations++;
      setFavorite(data.favorite);
    }
    function storage(event: StorageEvent) {
      if (event.key === feedbackIdentityEvent) changedIdentity();
      if (event.key === storageKey) refresh();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) changedIdentity();
    }
    changedIdentity();
    window.addEventListener(changedEvent, change);
    window.addEventListener('raui-session-changed', changedIdentity);
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', restored);
    return () => {
      read++;
      identityEpoch.current++;
      setOwnership(null);
      window.removeEventListener(changedEvent, change);
      window.removeEventListener('raui-session-changed', changedIdentity);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', restored);
    };
  }, [id, attempt]);
  const current = ownership?.id === id ? ownership : null;
  const ownerMetrics = current?.metrics ?? null;
  const ownerStatus = !current
    ? 'loading'
    : !current.available
      ? 'unavailable'
      : ownerMetrics
        ? 'owner'
        : 'other';
  return {
    favorite,
    note,
    actor,
    identity,
    ownerMetrics,
    ownerStatus,
    retry: () => setAttempt((n) => n + 1),
  };
}
