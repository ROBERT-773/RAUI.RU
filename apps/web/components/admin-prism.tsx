'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react';
import { api, ApiError } from '../lib/client';
import { prismLabels } from '../lib/prism-topics';
import styles from './admin-prism.module.css';

const endpoint = 'v1/admin/prism';
const eventNames = {
  open: 'Открытия',
  reopen: 'Повторные открытия',
  close: 'Закрытия',
  question: 'Вопросы',
  quick: 'Быстрые ответы',
  support: 'Переходы в поддержку',
};
type Stats = {
  enabled: boolean;
  rolloutLocked?: true;
  sessions: number;
  helpful: number;
  unhelpful: number;
  supportSessions: number;
  topics: { topic: string; count: number }[];
  events: Record<keyof typeof eventNames, number>;
  comments: { comment: string; topic: string; helpful: boolean }[];
};
const count = new Intl.NumberFormat('ru-RU');
const plural = new Intl.PluralRules('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const share = (part: number, total: number) =>
  total ? percent.format(part / total) : '—';
const topicLabel = (topic: string) =>
  Object.hasOwn(prismLabels, topic) ? prismLabels[topic] : 'Другое';

function Summary({ data }: { data: Stats }) {
  const { sessions, helpful, unhelpful, supportSessions, comments } = data;
  const ratings = helpful + unhelpful;
  const popular = data.topics
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const max = popular[0]?.count || 1;
  return (
    <>
      <dl className={styles.metrics}>
        <div>
          <dt>Сеансы</dt>
          <dd>{count.format(sessions)}</dd>
          <dd>За 30 дней</dd>
        </div>
        <div>
          <dt>Ответ помог</dt>
          <dd>{share(helpful, ratings)}</dd>
          <dd>
            {ratings
              ? count.format(helpful) +
                ' из ' +
                count.format(ratings) +
                (plural.select(ratings) === 'one' ? ' оценки' : ' оценок')
              : 'Нет оценок'}
          </dd>
        </div>
        <div>
          <dt>Перешли в поддержку</dt>
          <dd>{share(supportSessions, sessions)}</dd>
          <dd>
            {sessions
              ? count.format(supportSessions) +
                ' из ' +
                count.format(sessions) +
                (plural.select(sessions) === 'one' ? ' сеанса' : ' сеансов')
              : 'Нет сеансов'}
          </dd>
        </div>
        <div>
          <dt>Повторные открытия</dt>
          <dd>{count.format(data.events.reopen)}</dd>
          <dd>В том же сеансе</dd>
        </div>
      </dl>
      <div className={styles.columns}>
        <div>
          <h3>Популярные темы</h3>
          <p>Вопросы и быстрые ответы</p>
          {popular.length ? (
            <ol aria-label="Популярные темы" className={styles.bars}>
              {popular.map(({ topic, count: amount }) => (
                <li key={topic}>
                  <span>{topicLabel(topic)}</span>
                  <b>{count.format(amount)}</b>
                  <div aria-hidden="true">
                    <div style={{ width: (amount / max) * 100 + '%' }} />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.empty}>Пока нет вопросов и быстрых ответов.</p>
          )}
        </div>
        <div>
          <h3>Комментарии</h3>
          {comments.length ? (
            <ul
              className={styles.comments}
              aria-label="Комментарии к ответам"
              tabIndex={0}
            >
              {comments.map(({ topic, helpful, comment }, index) => {
                const Icon = helpful ? ThumbsUp : ThumbsDown;
                return (
                  <li key={index}>
                    <div
                      className={helpful ? styles.positive : styles.negative}
                    >
                      <Icon size={15} aria-hidden />
                      <b>{helpful ? 'Помогло' : 'Не помогло'}</b>
                      <span>{topicLabel(topic)}</span>
                    </div>
                    <p dir="auto">{comment}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.empty}>
              Пользователи пока не оставили комментариев.
            </p>
          )}
        </div>
      </div>
      <details className={styles.events}>
        <summary>Все действия в чате</summary>
        <dl>
          {(Object.keys(eventNames) as (keyof typeof eventNames)[]).map(
            (event) => (
              <div key={event}>
                <dt>{eventNames[event]}</dt>
                <dd>{count.format(data.events[event])}</dd>
              </div>
            ),
          )}
          <div>
            <dt>Помогло</dt>
            <dd>{count.format(helpful)}</dd>
          </div>
          <div>
            <dt>Не помогло</dt>
            <dd>{count.format(unhelpful)}</dd>
          </div>
        </dl>
      </details>
    </>
  );
}

export default function AdminPrism({ onDenied }: { onDenied: () => void }) {
  const [data, setData] = useState<Stats>();
  const [pending, setPending] = useState<'read' | 'write' | null>('read');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const request = useCallback(
    async (enabled?: boolean) => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        if (enabled === undefined) {
          const next = await api<Stats>(endpoint, 'GET', undefined, { signal });
          if (
            typeof next?.enabled !== 'boolean' ||
            (next.rolloutLocked !== undefined &&
              (next.rolloutLocked !== true || next.enabled)) ||
            ![
              next.sessions,
              next.helpful,
              next.unhelpful,
              next.supportSessions,
            ].every((value) => Number.isSafeInteger(value) && value >= 0) ||
            next.supportSessions > next.sessions ||
            !next.events ||
            !Object.keys(eventNames).every((k) =>
              Number.isSafeInteger(next.events[k as keyof typeof eventNames]),
            ) ||
            !Array.isArray(next.topics) ||
            !Array.isArray(next.comments) ||
            !next.topics.every(
              (item) =>
                typeof item?.topic === 'string' &&
                Number.isSafeInteger(item.count),
            ) ||
            !next.comments.every(
              (item) =>
                typeof item?.comment === 'string' &&
                typeof item.topic === 'string' &&
                typeof item.helpful === 'boolean',
            )
          )
            throw new Error('Invalid response');
          if (!signal.aborted) setData(next);
        } else {
          const saved = await api<{ enabled: boolean }>(
            endpoint,
            'PUT',
            { enabled },
            { requireSession: true, signal },
          );
          if (saved?.enabled !== enabled) throw new Error('Missing receipt');
          if (!signal.aborted) {
            setData((previous) => previous && { ...previous, enabled });
            setNotice(enabled ? 'Призма включена.' : 'Призма отключена.');
          }
        }
      } catch (failure) {
        if (active.current !== controller) return;
        setData(undefined);
        if (
          failure instanceof ApiError &&
          [401, 403].includes(failure.status)
        ) {
          onDenied();
          return;
        }
        setError(
          enabled === undefined
            ? 'Не удалось загрузить статистику Призмы.'
            : 'Не удалось подтвердить изменение. Обновите данные, чтобы проверить состояние Призмы.',
        );
      } finally {
        clearTimeout(timeout);
        if (active.current === controller) {
          active.current = null;
          setPending(null);
        }
      }
    },
    [onDenied],
  );

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void request();
    });
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = null;
    };
  }, [request]);

  function run(enabled?: boolean) {
    if (pending || active.current) return;
    setError('');
    setNotice('');
    setConfirm(false);
    setPending(enabled === undefined ? 'read' : 'write');
    if (enabled !== undefined) trigger.current?.focus();
    void request(enabled);
  }
  function cancel() {
    setConfirm(false);
    trigger.current?.focus();
  }
  const status =
    pending === 'read'
      ? 'Загружаем статистику…'
      : pending === 'write'
        ? 'Сохраняем…'
        : data?.rolloutLocked
          ? 'Включение Призмы заблокировано на сервере.'
          : notice;

  return (
    <section className={styles.panel} aria-labelledby="prism-title">
      <div className={styles.header}>
        <div className={styles.identity}>
          <img
            src="/raui-logo-sapphire-icon.svg"
            alt=""
            width="36"
            height="36"
          />
          <div>
            <h2 id="prism-title">Призма</h2>
            <p>Последние 30 дней</p>
          </div>
        </div>
        <div className={styles.actions}>
          {data && (
            <button
              type="button"
              ref={trigger}
              role="switch"
              aria-label="Показывать Призму на сайте"
              aria-checked={data.enabled}
              disabled={data.rolloutLocked}
              aria-disabled={!!pending || !!data.rolloutLocked}
              className={styles.toggle}
              onClick={() => {
                if (pending || data.rolloutLocked) return;
                if (confirm) cancel();
                else if (data.enabled) {
                  setNotice('');
                  setConfirm(true);
                } else run(true);
              }}
            >
              <span aria-hidden="true" />
              {data.enabled ? 'Включена' : 'Отключена'}
            </button>
          )}
          <button
            type="button"
            className={styles.refresh}
            disabled={!!pending || confirm}
            onClick={() => run()}
          >
            <RefreshCw size={16} aria-hidden />
            {error ? 'Повторить' : 'Обновить'}
          </button>
        </div>
      </div>
      <div role="status" className={styles.status}>
        {status}
      </div>
      {error && (
        <p role="alert" className={styles.alert}>
          {error}
        </p>
      )}
      {confirm && (
        <div
          role="group"
          aria-labelledby="prism-confirm-title"
          className={styles.confirm}
          onKeyDown={(event) => {
            if (event.key === 'Escape') cancel();
          }}
        >
          <h3 id="prism-confirm-title">Отключить Призму?</h3>
          <p id="prism-warning">
            Помощник исчезнет с сайта для всех пользователей. Его можно включить
            снова.
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              autoFocus
              aria-describedby="prism-confirm-title prism-warning"
              onClick={cancel}
            >
              Отмена
            </button>
            <button
              type="button"
              className={styles.disable}
              aria-describedby="prism-warning"
              onClick={() => run(false)}
            >
              Отключить
            </button>
          </div>
        </div>
      )}
      {data && <Summary data={data} />}
    </section>
  );
}
