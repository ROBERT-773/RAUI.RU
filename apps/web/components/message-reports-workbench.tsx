'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { messageReportReasons } from './message-report';

type Report = {
  id: string;
  body: string;
  reason: keyof typeof messageReportReasons;
  created_at: string;
};
type Queue = { items: Report[]; cursor: string | null };
const endpoint = 'v1/admin/message-reports';

export default function MessageReportsWorkbench() {
  const [queue, setQueue] = useState<Queue>();
  const [after, setAfter] = useState<string>();
  const [version, setVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    void api<Queue>(
      endpoint + (after ? '?after=' + encodeURIComponent(after) : ''),
    ).then(
      (result) => {
        if (active) setQueue(result);
      },
      (error: unknown) => {
        if (active)
          setLoadError(
            error instanceof ApiError && error.status === 403
              ? 'Очередь доступна администраторам.'
              : 'Не удалось загрузить жалобы.',
          );
      },
    );
    return () => {
      active = false;
    };
  }, [after, version]);

  function reload() {
    setLoadError('');
    setQueue(undefined);
    setVersion((previous) => previous + 1);
  }

  async function decide(id: string, action: 'dismiss' | 'hide') {
    setSubmitting(true);
    setNotice('');
    try {
      await api(`${endpoint}/${id}/decision`, 'POST', { action });
      setNotice(action === 'hide' ? 'Сообщение скрыто.' : 'Жалоба отклонена.');
      reload();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNotice('Другой администратор уже рассмотрел жалобу.');
        reload();
      } else setNotice('Не удалось сохранить решение.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="message-reports-title">
      <h1 id="message-reports-title">Жалобы на сообщения</h1>
      {notice && <p role="status">{notice}</p>}
      {loadError && <p role="alert">{loadError}</p>}
      {!queue && !loadError && <p role="status">Загружаем жалобы…</p>}
      {queue?.items.length === 0 && <p>На этой странице нет новых жалоб.</p>}
      {queue?.items.map((report) => (
        <article className="panel" key={report.id}>
          <h2>{messageReportReasons[report.reason]}</h2>
          <time dateTime={report.created_at}>
            {new Date(report.created_at).toLocaleString('ru-RU')}
          </time>
          <p>{report.body}</p>
          <div className="actions">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void decide(report.id, 'hide')}
            >
              Скрыть сообщение
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void decide(report.id, 'dismiss')}
            >
              Отклонить жалобу
            </button>
          </div>
        </article>
      ))}
      <div className="actions">
        {after && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setAfter(undefined);
              reload();
            }}
          >
            К началу очереди
          </button>
        )}
        {queue?.cursor && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setAfter(queue.cursor!);
              reload();
            }}
          >
            Следующие жалобы
          </button>
        )}
        <button
          type="button"
          disabled={submitting || (!queue && !loadError)}
          onClick={reload}
        >
          Обновить
        </button>
      </div>
    </section>
  );
}
