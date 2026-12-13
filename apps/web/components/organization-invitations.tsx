'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import styles from './agency-members.module.css';

export type InvitationRole = 'member' | 'admin';
export type InvitationTarget = { userId: string; role: InvitationRole };
type Invitation = {
  id: string;
  organizationId: string;
  organizationName: string;
  userId?: string;
  role: InvitationRole;
};
type Page = { items: Invitation[]; nextCursor: string | null };
type Props =
  | {
      organizationId: string;
      owner: boolean;
      inputId?: string;
      activeIds: string[];
      target: InvitationTarget | null;
      legacy?: boolean;
    }
  | { onAccepted?: (id: string) => void };

export function InvitationCode({ userId }: { userId: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(userId);
      setMessage('Код скопирован.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage('Код выделен. Скопируйте его вручную.');
    }
  }
  return (
    <details>
      <summary>Мой код для приглашения в организацию</summary>
      <label>
        Ваш код для приглашения
        <input ref={field} value={userId} readOnly />
      </label>
      <button type="button" onClick={() => void copy()}>
        Скопировать код
      </button>
      {message && <p role="status">{message}</p>}
    </details>
  );
}

export default function OrganizationInvitations(props: Props) {
  const manage = 'organizationId' in props ? props : undefined;
  const path = manage
    ? `v1/organizations/${manage.organizationId}/invitations`
    : 'v1/me/organization-invitations';
  const [rows, setRows] = useState<Invitation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [instruction, setInstruction] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [code, setCode] = useState(manage?.target?.userId ?? '');
  const [role, setRole] = useState<InvitationRole>(
    manage?.target?.role ?? 'member',
  );
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const writing = useRef(false);
  const target = manage?.target;
  useEffect(() => {
    if (target) input.current?.focus();
  }, [target]);

  const fetchPage = useCallback(
    (before?: string) => {
      const request = ++sequence.current;
      return api<Page>(
        before ? path + '?before=' + encodeURIComponent(before) : path,
      )
        .then((page) => {
          if (sequence.current !== request) return;
          if (!Array.isArray(page?.items))
            throw new Error('Invalid invitation list');
          setRows((previous) =>
            before
              ? [
                  ...previous,
                  ...page.items.filter(
                    (item) => !previous.some((row) => row.id === item.id),
                  ),
                ]
              : page.items,
          );
          setCursor(page.nextCursor);
        })
        .catch(() => {
          if (sequence.current === request)
            setError('Не удалось загрузить приглашения. Обновите список.');
        })
        .finally(() => {
          if (sequence.current === request) setLoading(false);
        });
    },
    [path],
  );

  async function copyInstruction() {
    const text =
      'Откройте свой кабинет RAUI по ссылке ' +
      window.location.origin +
      '/account?section=organizations. В аккаунте должны быть подтверждены почта и телефон. Найдите «Мой код для приглашения в организацию», скопируйте код и передайте его администратору. Когда приглашение появится в кабинете, нажмите «Принять».';
    try {
      await navigator.clipboard.writeText(text);
      setInstruction('');
      setCopyNotice('Инструкция скопирована.');
    } catch {
      setInstruction(text);
      setCopyNotice('Скопируйте текст инструкции вручную.');
    }
  }

  function load(before?: string) {
    setLoading(true);
    setError('');
    return fetchPage(before);
  }

  useEffect(() => {
    const generation = sequence;
    void fetchPage();
    return () => {
      generation.current++;
    };
  }, [fetchPage]);

  async function submit(
    action: 'invite' | 'accept' | 'decline' | 'revoke',
    item?: Invitation,
  ) {
    if (writing.current) return;
    const userId = code.trim().toLowerCase();
    if (action === 'invite' && manage?.activeIds.includes(userId)) {
      setError('Этот пользователь уже состоит в организации.');
      return;
    }
    writing.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'invite') {
        await api(path, 'POST', { userId, role });
        setCode('');
        setRole('member');
        setNotice('Приглашение отправлено в кабинет пользователя.');
        await load();
      } else if (item) {
        await api(`${path}/${item.id}/${action}`, 'POST', {});
        setRows((previous) => previous.filter((row) => row.id !== item.id));
        setNotice(
          action === 'accept'
            ? 'Вы вступили в организацию «' + item.organizationName + '».'
            : action === 'decline'
              ? 'Приглашение отклонено.'
              : 'Приглашение отозвано.',
        );
        if (action === 'accept' && 'onAccepted' in props)
          props.onAccepted?.(item.organizationId);
      }
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        (failure.status === 404 || failure.status === 409)
      ) {
        await load();
        setError(
          action === 'invite'
            ? 'Проверьте код пользователя, подтверждение его контактов и список приглашений.'
            : 'Приглашение уже изменилось. Проверьте список.',
        );
      } else {
        setError(
          'Не удалось подтвердить действие. Обновите список перед повтором.',
        );
      }
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  const title = manage
    ? manage.legacy
      ? 'Предыдущие приглашения'
      : 'Исходящие приглашения'
    : 'Приглашения в организации';
  return (
    <section
      aria-label={title}
      className={manage ? styles.invitation : undefined}
    >
      <h3>{title}</h3>
      {manage && !manage.legacy && (
        <>
          <p>
            Сотрудник найдёт личный код в своём кабинете RAUI в разделе «Мой код
            для приглашения в организацию». Доступ откроется после принятия
            приглашения.
          </p>
          <button type="button" onClick={() => void copyInstruction()}>
            Скопировать инструкцию для сотрудника
          </button>
          {copyNotice && <p role="status">{copyNotice}</p>}
          {instruction && (
            <textarea
              className={styles.instruction}
              readOnly
              aria-label="Инструкция для сотрудника"
              value={instruction}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit('invite');
            }}
          >
            <label>
              Код пользователя
              <input
                ref={input}
                id={manage.inputId}
                autoComplete="off"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={36}
                pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                disabled={busy}
              />
            </label>
            {manage.owner && (
              <label>
                Роль в организации
                <select
                  value={role}
                  disabled={busy}
                  onChange={(e) =>
                    setRole(e.target.value === 'admin' ? 'admin' : 'member')
                  }
                >
                  <option value="member">Сотрудник</option>
                  <option value="admin">Администратор</option>
                </select>
              </label>
            )}
            <button disabled={busy || loading}>Пригласить сотрудника</button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">Загружаем приглашения…</p>}
      {!loading && !error && !rows.length && <p>Ожидающих приглашений нет.</p>}
      <ul>
        {rows.map((item) => (
          <li key={item.id}>
            {manage ? 'Код пользователя ' + item.userId : item.organizationName}{' '}
            · {item.role === 'admin' ? 'Администратор' : 'Сотрудник'}
            <div className="actions">
              {manage ? (
                (manage.owner || item.role === 'member') && (
                  <button
                    type="button"
                    disabled={busy || loading}
                    onClick={() => void submit('revoke', item)}
                  >
                    Отозвать
                  </button>
                )
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy || loading}
                    onClick={() => void submit('accept', item)}
                  >
                    Принять
                  </button>
                  <button
                    type="button"
                    disabled={busy || loading}
                    onClick={() => void submit('decline', item)}
                  >
                    Отклонить
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {cursor && (
        <button
          type="button"
          disabled={busy || loading}
          onClick={() => void load(cursor)}
        >
          Показать ещё
        </button>
      )}
      <button
        type="button"
        disabled={busy || loading}
        onClick={() => void load()}
      >
        Обновить приглашения
      </button>
    </section>
  );
}
