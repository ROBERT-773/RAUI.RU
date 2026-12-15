'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { auditUuid, type AuditEvent } from '../lib/admin-audit';

const actions: Record<string, string> = {
  'moderation.decided': 'Решение по объявлению',
  'admin.registration.decided': 'Решение по регистрации',
  'admin.staff.permission.changed': 'Изменение прав сотрудника',
  'admin.organization.changed': 'Изменение организации',
  'listing.status.changed': 'Изменение статуса объявления',
  'auth.login': 'Вход в аккаунт',
  'auth.registered': 'Регистрация аккаунта',
  other: 'Другое действие',
};
const entities: Record<string, string> = {
  listing: 'Объявление',
  user: 'Аккаунт',
  organization: 'Организация',
  property: 'Объект недвижимости',
  media: 'Медиафайл',
  feed: 'Источник XML',
  other: 'Другая запись',
};
export default function AdminAudit() {
  const [filter, setFilter] = useState('');
  const [request, setRequest] = useState({ entityId: '', after: '' });
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [next, setNext] = useState('');
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'error' | 'denied' | 'expired'
  >('loading');
  useEffect(() => {
    let current = true;
    const params = new URLSearchParams();
    if (request.entityId) params.set('entityId', request.entityId);
    if (request.after) params.set('after', request.after);
    api<AuditEvent[]>(
      'v1/admin/audit' + (params.size ? '?' + params : ''),
    ).then(
      (items) => {
        if (!current) return;
        setRows((previous) =>
          request.after ? [...previous, ...items] : items,
        );
        setNext(items.length === 100 ? items.at(-1)!.id : '');
        setStatus('ready');
      },
      (error) => {
        if (!current) return;
        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          setRows([]);
          setNext('');
          setFilter('');
          setStatus(error.status === 401 ? 'expired' : 'denied');
        } else setStatus('error');
      },
    );
    return () => {
      current = false;
    };
  }, [request]);
  function load(entityId: string, after = '') {
    if (!after) setRows([]);
    setStatus('loading');
    setNext('');
    setRequest({ entityId, after });
  }
  return (
    <>
      <h1>Журнал действий</h1>
      <Link href="/account">
        {status === 'expired' ? 'Войти в аккаунт' : 'В кабинет'}
      </Link>
      {status === 'expired' || status === 'denied' ? (
        <p role="alert">
          {status === 'expired'
            ? 'Сессия истекла. Войдите снова.'
            : 'Для просмотра журнала нужен доступ администратора.'}
        </p>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              load(filter.trim());
            }}
          >
            <label>
              Идентификатор объекта
              <input
                name="entityId"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                pattern={auditUuid}
                maxLength={36}
              />
            </label>
            <button type="submit">Найти действия</button>
            {request.entityId && (
              <button
                type="button"
                onClick={() => {
                  setFilter('');
                  load('');
                }}
              >
                Сбросить фильтр
              </button>
            )}
          </form>
          {rows.length > 0 && (
            <ol aria-label="Действия от ранних к поздним">
              {rows.map((row) => (
                <li key={row.id}>
                  <strong>
                    {Object.hasOwn(actions, row.action)
                      ? actions[row.action]
                      : actions.other}
                  </strong>
                  {' · '}
                  <time dateTime={row.createdAt}>
                    {new Date(row.createdAt).toLocaleString('ru-RU')}
                  </time>
                  <p>
                    {Object.hasOwn(entities, row.entityType)
                      ? entities[row.entityType]
                      : entities.other}
                    {' · '}
                    {row.system
                      ? 'Системное действие'
                      : 'Действие пользователя'}{' '}
                    · № {row.id}
                  </p>
                  {row.entityId && (
                    <details>
                      <summary>Идентификатор объекта</summary>
                      <code style={{ overflowWrap: 'anywhere' }}>
                        {row.entityId}
                      </code>
                    </details>
                  )}
                </li>
              ))}
            </ol>
          )}
          {status === 'loading' && <p role="status">Загружаем журнал…</p>}
          {status === 'ready' && rows.length === 0 && (
            <p>
              {request.entityId
                ? 'Для этого объекта записей нет.'
                : 'В журнале пока нет записей.'}
            </p>
          )}
          {status === 'ready' && next && (
            <button onClick={() => load(request.entityId, next)}>
              Показать ещё
            </button>
          )}
          {status === 'error' && (
            <>
              <p role="alert">Не удалось загрузить журнал действий.</p>
              <button onClick={() => load(request.entityId, request.after)}>
                Повторить
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}
