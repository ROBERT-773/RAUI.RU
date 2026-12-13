'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';
import type { UserRole } from '@raui/types/core';
import {
  supportTopics,
  supportUuid,
  type AdminSupportTicket,
} from '../lib/support';
import styles from './admin-support.module.css';

const roleNames: Record<UserRole, string> = {
  buyer: 'Покупатель',
  owner: 'Собственник',
  agent: 'Риелтор',
  agency: 'Агентство',
  developer: 'Застройщик',
  admin: 'Администратор',
};

export default function AdminSupport({
  ticketId,
}: { ticketId?: string | undefined } = {}) {
  const [denied, setDenied] = useState<401 | 403>();
  return (
    <>
      <h1>Обращения в поддержку</h1>
      <Link href="/admin">
        {denied === 401 ? 'Служебный вход' : 'В служебный кабинет'}
      </Link>
      {ticketId !== undefined && (
        <p>
          <Link href="/admin/support">Все обращения</Link>
        </p>
      )}
      {denied ? (
        <p role="alert">
          {denied === 401
            ? 'Сессия истекла. Войдите снова.'
            : 'Для просмотра нужен доступ администратора.'}
        </p>
      ) : ticketId !== undefined ? (
        supportUuid.test(ticketId) ? (
          <TicketDetail key={ticketId} id={ticketId} onDenied={setDenied} />
        ) : (
          <p role="alert">Некорректная ссылка на обращение.</p>
        )
      ) : (
        <Queue onDenied={setDenied} />
      )}
    </>
  );
}
type Denied = (status: 401 | 403) => void;
function deniedStatus(error: unknown) {
  return error instanceof ApiError &&
    (error.status === 401 || error.status === 403)
    ? error.status
    : undefined;
}
function TicketDetail({ id, onDenied }: { id: string; onDenied: Denied }) {
  const [ticket, setTicket] = useState<AdminSupportTicket>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<AdminSupportTicket>('v1/admin/support/' + id).then(
      (value) => {
        if (active) setTicket(value);
      },
      (err) => {
        if (!active) return;
        const lost = deniedStatus(err);
        if (lost) onDenied(lost);
        else
          setError(
            err instanceof ApiError && err.status === 404
              ? 'Обращение не найдено.'
              : 'Не удалось загрузить обращение.',
          );
      },
    );
    return () => {
      active = false;
    };
  }, [id, attempt, onDenied]);
  function refresh(message = '') {
    setTicket(undefined);
    setError('');
    setNotice(message);
    setAttempt((n) => n + 1);
  }
  return (
    <>
      {notice && <p role="status">{notice}</p>}
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button type="button" onClick={() => refresh()}>
            Повторить загрузку
          </button>
        </>
      ) : ticket ? (
        <Answer ticket={ticket} onDenied={onDenied} done={refresh} />
      ) : (
        <p role="status">Загружаем обращение…</p>
      )}
    </>
  );
}
function Queue({ onDenied }: { onDenied: Denied }) {
  const [request, setRequest] = useState({ topic: '', cursor: '' });
  const { topic, cursor } = request;
  const [items, setItems] = useState<AdminSupportTicket[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (request.topic) query.set('topic', request.topic);
    if (request.cursor) query.set('after', request.cursor);
    api<{ items: AdminSupportTicket[]; nextCursor: string | null }>(
      'v1/admin/support?' + query,
    ).then(
      (page) => {
        if (active) {
          setItems(page.items);
          setNext(page.nextCursor);
          setStatus('ready');
        }
      },
      (err) => {
        if (!active) return;
        const lost = deniedStatus(err);
        if (lost) onDenied(lost);
        else setStatus('error');
      },
    );
    return () => {
      active = false;
    };
  }, [request, onDenied]);
  function load(topic: string, cursor: string) {
    setItems([]);
    setNext(null);
    setNotice('');
    setStatus('loading');
    setRequest({ topic, cursor });
  }
  return (
    <>
      <label>
        Тема обращения
        <select value={topic} onChange={(e) => load(e.target.value, '')}>
          <option value="">Все темы</option>
          {Object.entries(supportTopics).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {notice && <p role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Загружаем очередь…</p>}
      {status === 'error' && <p role="alert">Не удалось загрузить очередь.</p>}
      {status === 'ready' && !items.length && (
        <p>В этой очереди обращений нет.</p>
      )}
      {items.map((row) => (
        <Answer
          key={row.id}
          ticket={row}
          onDenied={onDenied}
          done={(msg) => {
            setNotice(msg);
            setItems((list) => list.filter((it) => it.id !== row.id));
          }}
        />
      ))}
      {next && (
        <button onClick={() => load(topic, next)}>Следующие обращения</button>
      )}
      {cursor && (
        <button onClick={() => load(topic, '')}>В начало очереди</button>
      )}
      {status !== 'loading' && (
        <button onClick={() => load(topic, cursor)}>Обновить очередь</button>
      )}
    </>
  );
}
function Answer({
  ticket,
  done,
  onDenied,
}: {
  ticket: AdminSupportTicket;
  done: (message: string) => void;
  onDenied: Denied;
}) {
  const [reply, setReply] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <section
      className={`panel ${styles.ticket}`}
      aria-labelledby={'topic-' + ticket.id}
    >
      <div className={styles.heading}>
        <h2 id={'topic-' + ticket.id}>{supportTopics[ticket.topic]}</h2>
        <time dateTime={ticket.createdAt}>
          {new Date(ticket.createdAt).toLocaleString('ru-RU')}
        </time>
      </div>
      <p className={styles.author}>
        {ticket.author ? (
          <>
            <strong>{ticket.author.displayName}</strong>
            {' · '}
            {roleNames[ticket.author.role]}
          </>
        ) : (
          'Без привязанного аккаунта'
        )}
      </p>
      <p className={styles.message}>{ticket.message}</p>
      {ticket.listingId && (
        <Link href={'/listings/' + ticket.listingId}>Открыть объявление</Link>
      )}
      {ticket.reply != null ? (
        <>
          <h3>Ответ поддержки</h3>
          {ticket.repliedAt && (
            <time dateTime={ticket.repliedAt}>
              {new Date(ticket.repliedAt).toLocaleString('ru-RU')}
            </time>
          )}
          <p className={styles.message}>{ticket.reply}</p>
        </>
      ) : (
        <form
          className={styles.reply}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || !reply.trim()) return;
            setBusy(true);
            setError('');
            try {
              await api('v1/admin/support/' + ticket.id + '/reply', 'POST', {
                reply: reply.trim(),
              });
              done('Ответ сохранён и доступен автору обращения.');
            } catch (err) {
              const lost = deniedStatus(err);
              if (lost) onDenied(lost);
              else if (err instanceof ApiError && err.status === 409)
                done('Другой сотрудник уже ответил на это обращение.');
              else setError('Не удалось сохранить ответ. Попробуйте ещё раз.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Ответ автору
            <textarea
              required
              rows={2}
              maxLength={2000}
              disabled={busy}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !reply.trim()}>
            {busy ? 'Сохраняем…' : 'Ответить'}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}
