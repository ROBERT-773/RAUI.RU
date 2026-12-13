'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle } from 'lucide-react';
import { api, ApiError } from '../lib/client';
import type { InvitationRole } from './organization-invitations';
import styles from './agency-members.module.css';
import auth from './auth-dialog.module.css';

type Entry = {
  id: string;
  email: string;
  role: InvitationRole;
  awaitingPhone: boolean;
};

export default function OrganizationEmailOutbox({
  organizationId,
  owner,
  inputId,
  target,
}: {
  organizationId: string;
  owner: boolean;
  inputId: string;
  target: { email: string; role: InvitationRole } | null;
}) {
  const endpoint = `v1/organizations/${organizationId}/email-invitations`;
  const [email, setEmail] = useState(target?.email ?? '');
  const [role, setRole] = useState<InvitationRole>(target?.role ?? 'member');
  const [items, setItems] = useState<Entry[]>();
  const [version, setVersion] = useState(0);
  const [operation, setOperation] = useState<string | null>(null);
  const busy = operation !== null;
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const writing = useRef(false);
  useEffect(() => {
    if (target) input.current?.focus();
  }, [target]);
  useEffect(() => {
    let active = true;
    api<{ items: Entry[] }>(endpoint)
      .then(({ items: rows }) => {
        if (active) setItems(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [endpoint, version]);

  function reload() {
    setLoadError(false);
    setVersion((previous) => previous + 1);
  }

  async function change(invitationId?: string) {
    if (writing.current) return;
    writing.current = true;
    setOperation(invitationId ?? 'send');
    setError('');
    setNotice('');
    try {
      if (invitationId) {
        await api(`${endpoint}/${invitationId}/revoke`, 'POST', {});
        setItems((rows) => rows?.filter(({ id }) => id !== invitationId));
        setNotice('Приглашение отозвано.');
      } else {
        await api(endpoint, 'POST', {
          email: email.trim(),
          role: owner ? role : 'member',
        });
        setEmail('');
        setRole('member');
        setNotice('Ссылка на приглашение отправлена на email.');
      }
      reload();
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 409
          ? 'Проверьте, есть ли у сотрудника доступ или открытое приглашение. Если лимит отправок исчерпан, попробуйте позже.'
          : failure instanceof ApiError && failure.status === 503
            ? 'Почта сейчас недоступна. Повторите отправку позже.'
            : 'Не удалось выполнить действие. Проверьте адрес и повторите попытку.',
      );
      reload();
    } finally {
      writing.current = false;
      setOperation(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change();
  }

  return (
    <section
      className={styles.invitation}
      aria-label="Приглашения по электронной почте"
    >
      <h3>Приглашения по электронной почте</h3>
      <p>
        Сотрудник получит ссылку на почту и подтвердит телефон по SMS. Ссылка
        действует 48 часов.
      </p>
      <form onSubmit={submit} aria-busy={busy || undefined}>
        <label>
          Email сотрудника
          <input
            ref={input}
            id={inputId}
            type="email"
            autoComplete="off"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
          />
        </label>
        {owner && (
          <label>
            Роль в организации
            <select
              value={role}
              disabled={busy}
              onChange={(event) =>
                setRole(event.target.value === 'admin' ? 'admin' : 'member')
              }
            >
              <option value="member">Риелтор</option>
              <option value="admin">Администратор</option>
            </select>
          </label>
        )}
        <button className={auth.withProgress} disabled={busy}>
          {operation === 'send' && (
            <LoaderCircle
              className={auth.progressIcon}
              size={16}
              aria-hidden="true"
            />
          )}
          {operation === 'send'
            ? 'Отправляем приглашение…'
            : 'Отправить приглашение'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loadError ? (
        <div>
          <p role="alert">Не удалось загрузить список приглашений.</p>
          <button type="button" onClick={reload}>
            Обновить приглашения
          </button>
        </div>
      ) : items?.length ? (
        <ul>
          {items.map((entry) => (
            <li key={entry.id}>
              {entry.email} ·{' '}
              {entry.role === 'admin' ? 'Администратор' : 'Риелтор'}{' '}
              <span>
                {entry.awaitingPhone
                  ? ' · Ожидает подтверждения телефона'
                  : ' · Приглашение отправлено'}
              </span>{' '}
              {(owner || entry.role === 'member') && (
                <button
                  type="button"
                  disabled={busy}
                  className={auth.withProgress}
                  aria-label={
                    operation === entry.id
                      ? `Отзываем приглашение для ${entry.email}`
                      : `Отозвать приглашение для ${entry.email}`
                  }
                  onClick={() => void change(entry.id)}
                >
                  {operation === entry.id && (
                    <LoaderCircle
                      className={auth.progressIcon}
                      size={16}
                      aria-hidden="true"
                    />
                  )}
                  {operation === entry.id ? 'Отзываем…' : 'Отозвать'}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : items ? (
        <p>Ожидающих приглашений нет.</p>
      ) : (
        <p role="status">Загружаем приглашения…</p>
      )}
    </section>
  );
}
