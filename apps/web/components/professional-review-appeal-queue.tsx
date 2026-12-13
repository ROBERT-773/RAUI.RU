'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import styles from './professional-review-appeal-queue.module.css';

type ReviewAppeal = {
  id: string;
  profileId: string;
  profileName: string;
  authorName: string;
  rating: number;
  createdAt: string;
  text: string;
  ownerReply: { text: string; createdAt: string; version: number } | null;
  appeal: {
    state: 'pending' | 'dismissed' | 'removed';
    reason: string;
    explanation: string | null;
    createdAt: string;
    decidedAt: string | null;
  };
};
type Queue = {
  items: ReviewAppeal[];
  page: number;
  hasMore: boolean;
  canDecide?: boolean;
};
type Decision = 'dismiss' | 'remove';

const endpoint = 'v1/admin/professional-review-appeals';
const explanationLimit = 2000;
const date = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeZone: 'Europe/Moscow',
});
const accessError =
  'Доступ к жалобам на отзывы завершился. Проверьте вход и права сотрудника.';
const accessLost = (error: unknown) =>
  error instanceof ApiError && [401, 403].includes(error.status);

export default function ProfessionalReviewAppealQueue() {
  const [request, setRequest] = useState({ page: 1, reconcile: false });
  const [queue, setQueue] = useState<Queue>();
  const [editorId, setEditorId] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [deciding, setDeciding] = useState(false);
  const active = useRef(false);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    api<Queue>(endpoint + '?page=' + request.page).then(
      (value) => {
        if (!current) return;
        if (!value.items.length && request.page > 1) {
          setRequest({ ...request, page: 1 });
          return;
        }
        setQueue(value);
        if (request.reconcile)
          setNotice('Очередь обновлена. Проверьте список жалоб.');
        setEditorId((id) =>
          value.canDecide !== false &&
          value.items.some((item) => item.id === id)
            ? id
            : undefined,
        );
      },
      (error: unknown) => {
        if (!current) return;
        if (accessLost(error)) setEditorId(undefined);
        setLoadError(
          accessLost(error)
            ? accessError
            : 'Не удалось загрузить жалобы. Обновите очередь.',
        );
      },
    );
    return () => {
      current = false;
    };
  }, [request]);

  useEffect(() => {
    if (editorId && queue) textarea.current?.focus();
  }, [editorId, queue]);

  function load(page: number, reconcile = false) {
    setQueue(undefined);
    setLoadError('');
    setActionError('');
    setRequest({ page, reconcile });
  }

  async function decide(id: string, decision: Decision) {
    const explanation = drafts[id]?.trim();
    if (
      !queue ||
      queue.canDecide === false ||
      inFlight.current ||
      !explanation ||
      explanation.length > explanationLimit
    )
      return;
    inFlight.current = true;
    setDeciding(true);
    setNotice('');
    setActionError('');
    try {
      await api(endpoint + '/' + id + '/decision', 'POST', {
        decision,
        explanation,
      });
      if (!active.current) return;
      setDrafts((value) => {
        const remaining = { ...value };
        delete remaining[id];
        return remaining;
      });
      setEditorId(undefined);
      setNotice(
        decision === 'dismiss'
          ? 'Жалоба отклонена. Отзыв остаётся на сайте.'
          : 'Отзыв удалён с сайта.',
      );
      heading.current?.focus();
      load(queue.page);
    } catch (error) {
      if (!active.current) return;
      if (accessLost(error)) {
        heading.current?.focus();
        setQueue(undefined);
        setEditorId(undefined);
        setLoadError(accessError);
      } else if (
        error instanceof ApiError &&
        [404, 409].includes(error.status)
      ) {
        setNotice('Очередь изменилась. Загружаем актуальные жалобы.');
        heading.current?.focus();
        load(queue.page, true);
      } else {
        setActionError(
          'Не удалось подтвердить решение. Обоснование осталось в форме. Обновите очередь или повторите отправку.',
        );
      }
    } finally {
      inFlight.current = false;
      if (active.current) setDeciding(false);
    }
  }

  return (
    <section
      className={'panel ' + styles.queue}
      aria-labelledby="professional-review-appeals"
    >
      <header className={styles.header}>
        <h2 id="professional-review-appeals" ref={heading} tabIndex={-1}>
          Жалобы на отзывы
        </h2>
        <button
          type="button"
          className={styles.button}
          disabled={deciding || (!queue && !loadError)}
          onClick={() => {
            setNotice('');
            load(request.page);
          }}
        >
          Обновить жалобы
        </button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {loadError && <p role="alert">{loadError}</p>}
      {!queue && !loadError && <p role="status">Загружаем жалобы…</p>}
      {queue && (
        <>
          {!queue.items.length && <p>Жалоб на рассмотрении нет.</p>}
          {queue.items.length > 0 && (
            <div className={styles.list}>
              {queue.items.map((item) => {
                const titleId = 'appeal-profile-' + item.id;
                const editor = editorId === item.id;
                const editorPanel = 'appeal-decision-' + item.id;
                const explanation = drafts[item.id] ?? '';
                return (
                  <article
                    className={styles.card}
                    key={item.id}
                    aria-labelledby={titleId}
                  >
                    <header className={styles.cardHeader}>
                      <h3 id={titleId}>
                        <Link href={'/professionals/' + item.profileId}>
                          {item.profileName}
                        </Link>
                      </h3>
                      <span className={styles.waiting}>На рассмотрении</span>
                    </header>
                    <div className={styles.review}>
                      <h4>{item.text ? 'Отзыв' : 'Оценка без комментария'}</h4>
                      <p className={styles.meta}>
                        <span>{item.authorName}</span>
                        <span>Оценка {item.rating} из 5</span>
                        <time dateTime={item.createdAt}>
                          {date.format(new Date(item.createdAt))}
                        </time>
                      </p>
                      {item.text && <p>{item.text}</p>}
                    </div>
                    {item.ownerReply && (
                      <div className={styles.reply}>
                        <h4>Ответ специалиста</h4>
                        <p className={styles.meta}>
                          <time dateTime={item.ownerReply.createdAt}>
                            {date.format(new Date(item.ownerReply.createdAt))}
                          </time>
                        </p>
                        <p>{item.ownerReply.text}</p>
                      </div>
                    )}
                    <div className={styles.reason}>
                      <h4>Причина жалобы</h4>
                      <p className={styles.meta}>
                        Подана{' '}
                        <time dateTime={item.appeal.createdAt}>
                          {date.format(new Date(item.appeal.createdAt))}
                        </time>
                      </p>
                      <p>{item.appeal.reason}</p>
                    </div>
                    {queue.canDecide !== false && (
                      <>
                        <button
                          type="button"
                          className={
                            editor
                              ? styles.button
                              : styles.button + ' ' + styles.open
                          }
                          aria-expanded={editor}
                          aria-controls={editorPanel}
                          disabled={deciding}
                          onClick={() => {
                            setActionError('');
                            setEditorId(editor ? undefined : item.id);
                          }}
                        >
                          {editor ? 'Свернуть решение' : 'Рассмотреть жалобу'}
                        </button>
                        <form
                          id={editorPanel}
                          className={styles.editor}
                          hidden={!editor}
                          aria-busy={deciding && editor}
                          onSubmit={(event) => {
                            event.preventDefault();
                            const submitter = (event.nativeEvent as SubmitEvent)
                              .submitter as HTMLButtonElement | null;
                            const decision = submitter?.value;
                            if (decision === 'dismiss' || decision === 'remove')
                              void decide(item.id, decision);
                          }}
                        >
                          <label htmlFor={'appeal-explanation-' + item.id}>
                            Обоснование решения
                          </label>
                          <textarea
                            id={'appeal-explanation-' + item.id}
                            ref={editor ? textarea : undefined}
                            required
                            rows={3}
                            maxLength={explanationLimit}
                            readOnly={deciding}
                            value={explanation}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setDrafts((drafts) => ({
                                ...drafts,
                                [item.id]: value,
                              }));
                            }}
                          />
                          {editor && actionError && (
                            <p role="alert" className={styles.error}>
                              {actionError}
                            </p>
                          )}
                          <div className={styles.operations}>
                            <button
                              className={styles.button}
                              type="submit"
                              value="dismiss"
                              disabled={deciding || !explanation.trim()}
                            >
                              Отклонить жалобу
                            </button>
                            <button
                              className={styles.button + ' ' + styles.remove}
                              type="submit"
                              value="remove"
                              disabled={deciding || !explanation.trim()}
                            >
                              Удалить отзыв
                            </button>
                          </div>
                        </form>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {(queue.page > 1 || queue.hasMore) && (
            <nav
              className={styles.pagination}
              aria-label="Страницы очереди жалоб"
            >
              <button
                type="button"
                className={styles.button}
                disabled={deciding || queue.page <= 1}
                onClick={() => {
                  setNotice('');
                  heading.current?.focus();
                  load(queue.page - 1);
                }}
              >
                Назад
              </button>
              <span>Страница {queue.page}</span>
              <button
                type="button"
                className={styles.button}
                disabled={deciding || !queue.hasMore}
                onClick={() => {
                  setNotice('');
                  heading.current?.focus();
                  load(queue.page + 1);
                }}
              >
                Дальше
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
