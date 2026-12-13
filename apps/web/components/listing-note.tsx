'use client';
import { useEffect, useRef, useState } from 'react';
import MapIcon from './map-icon';
import styles from './listing-icon-actions.module.css';
import { useListingMark } from './use-listing-mark';
import { api } from '../lib/client';
import { useAccountAction } from './use-account-action';

export default function ListingNote({
  listingId,
  initialNote,
  compact,
  inActionPanel = false,
}: {
  listingId: string;
  initialNote?: string;
  compact?: boolean;
  inActionPanel?: boolean;
}) {
  const [saved, setSaved] = useState(initialNote);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { run, dialog } = useAccountAction(setMessage);
  const identity = useRef(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!inActionPanel) return;
    if (editing) {
      editor.current?.focus();
      restoreFocus.current = true;
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing, inActionPanel]);
  useEffect(() => {
    const identityEpoch = identity;
    const changed = () => {
      identity.current++;
      setSaved(undefined);
      setEditing(false);
      setDraft('');
      setBusy(false);
      setMessage('');
    };
    window.addEventListener('raui-session-changed', changed);
    return () => {
      identityEpoch.current++;
      window.removeEventListener('raui-session-changed', changed);
    };
  }, []);
  const path = 'v1/account/listing-notes/' + listingId;

  async function load() {
    const epoch = identity.current;
    setBusy(true);
    try {
      const result = await api<{ note: string }>(path);
      if (epoch !== identity.current) return;
      setSaved(result.note);
      setDraft(result.note);
      setEditing(true);
      setMessage('');
    } finally {
      setBusy(false);
    }
  }
  async function store(text: string) {
    const epoch = identity.current;
    setBusy(true);
    try {
      const result = await api<{ note: string }>(path, 'PATCH', { note: text });
      if (epoch !== identity.current) return;
      setSaved(result.note);
      setEditing(false);
      setMessage(result.note ? 'Заметка сохранена' : 'Заметка удалена');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось сохранить заметку',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {saved && !editing && !inActionPanel && (
        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {saved}
        </p>
      )}
      {editing ? (
        <>
          <label>
            Личная заметка
            <textarea
              ref={editor}
              maxLength={2000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy || !draft.trim()}
            onClick={() => void store(draft)}
          >
            Сохранить
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing(false)}
          >
            Отмена
          </button>
        </>
      ) : (
        <button
          ref={trigger}
          type="button"
          className={compact ? styles.action : undefined}
          aria-label={compact ? 'Личная заметка' : undefined}
          data-tip="Личная заметка"
          disabled={busy}
          onClick={(event) =>
            run(event, 'Войдите, чтобы сделать личную заметку', load)
          }
        >
          {compact ? (
            <>
              <MapIcon name="pencil" />
              {inActionPanel && <span>Заметка</span>}
            </>
          ) : saved ? (
            'Изменить заметку'
          ) : (
            'Заметка'
          )}
        </button>
      )}
      {saved && (!inActionPanel || editing) && (
        <button
          type="button"
          aria-label="Удалить заметку"
          disabled={busy}
          onClick={() => void store('')}
        >
          Удалить заметку
        </button>
      )}
      {message && <small role="status">{message}</small>}
      {dialog}
    </div>
  );
}

export function ListingRowNote({ listingId }: { listingId: string }) {
  const { actor, note } = useListingMark(listingId);
  return (
    <ListingNote
      key={actor + ':' + note}
      listingId={listingId}
      initialNote={note}
      compact
    />
  );
}
