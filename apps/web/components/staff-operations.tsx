'use client';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';
import styles from './staff-overview.module.css';

interface Snapshot {
  dependencies: string;
  search: 'ok' | 'unavailable' | 'index_blocked';
  queues: { queue: string; state: string; count: number }[];
}
const queueLabels: Record<string, string> = {
  media: 'Фото и видео',
  professional: 'Импорт объявлений',
  notifications: 'Уведомления',
  trust: 'Проверка объектов',
  search: 'Обновление поиска',
  commerce: 'Обработка платежей',
};
const stateLabels: Record<string, string> = {
  pending: 'ожидают',
  running: 'в работе',
  dead: 'с ошибкой',
  failed: 'с ошибкой',
};
export default function StaffOperations() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [sequence, setSequence] = useState(0);
  useEffect(() => {
    let current = true;
    api<Snapshot>('v1/admin/operations').then(
      (value) => {
        if (current) setSnapshot(value);
      },
      (reason) => {
        if (current)
          setError(
            reason instanceof ApiError && [401, 403].includes(reason.status)
              ? 'Для просмотра нужен доступ администратора.'
              : 'Не удалось получить состояние сервисов.',
          );
      },
    );
    return () => {
      current = false;
    };
  }, [sequence]);
  const jobs = snapshot?.queues.filter(
    (item) => stateLabels[item.state] && item.count > 0,
  );
  return (
    <section className={styles.operations}>
      <h1>Состояние сайта</h1>
      {error && <p role="alert">{error}</p>}
      {!error && !snapshot && <p role="status">Проверяем сервисы…</p>}
      {snapshot && (
        <>
          <dl>
            <dt>База данных и кеш</dt>
            <dd>{snapshot.dependencies === 'ok' ? 'Доступны' : 'Сбой'}</dd>
            <dt>Поиск</dt>
            <dd>
              {snapshot.search === 'ok'
                ? 'Доступен'
                : snapshot.search === 'index_blocked'
                  ? 'Запись заблокирована'
                  : 'Недоступен'}
            </dd>
          </dl>
          <h2>Фоновые задачи</h2>
          {jobs?.length ? (
            <ul>
              {jobs.map((item) => (
                <li key={item.queue + '-' + item.state}>
                  {queueLabels[item.queue] ?? item.queue} ·{' '}
                  {stateLabels[item.state]}: {item.count}
                </li>
              ))}
            </ul>
          ) : (
            <p>Нет ожидающих, выполняющихся или ошибочных задач.</p>
          )}
        </>
      )}
      <button
        type="button"
        disabled={!error && !snapshot}
        onClick={() => {
          setSnapshot(undefined);
          setError('');
          setSequence((value) => value + 1);
        }}
      >
        Обновить
      </button>
    </section>
  );
}
