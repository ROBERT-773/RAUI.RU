'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';

type Review = {
  id: string;
  profileId: string;
  profileName: string;
  rating: number;
  text: string;
  authorName: string;
  createdAt: string;
};
type Queue = { items: Review[]; page: number; hasMore: boolean };
const path = 'v1/admin/professional-reviews';
const date = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  dateStyle: 'long',
});
const accessLost = (error: unknown) =>
  error instanceof ApiError && [401, 403].includes(error.status);

export default function ProfessionalReviewQueue() {
  const [request, setRequest] = useState({ page: 1 });
  const [queue, setQueue] = useState<Queue>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deciding, setDeciding] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    api<Queue>(path + '?page=' + request.page).then(
      (value) => {
        if (current) setQueue(value);
      },
      (failure: unknown) => {
        if (!current) return;
        setError(
          accessLost(failure)
            ? 'Доступ к отзывам завершился. Проверьте вход и права сотрудника.'
            : 'Не удалось загрузить отзывы. Обновите очередь.',
        );
      },
    );
    return () => {
      current = false;
    };
  }, [request]);
  function load(page: number) {
    setQueue(undefined);
    setError('');
    setRequest({ page });
  }
  async function decide(review: Review, decision: 'approve' | 'reject') {
    if (pending.current || !queue) return;
    pending.current = true;
    setDeciding(true);
    setError('');
    setNotice('');
    try {
      await api(path + '/' + review.id + '/decision', 'POST', { decision });
      if (!mounted.current) return;
      setNotice(
        decision === 'approve' ? 'Отзыв опубликован.' : 'Отзыв отклонён.',
      );
      const lastOnPage = queue.items.length === 1 && !queue.hasMore;
      load(lastOnPage ? Math.max(1, queue.page - 1) : queue.page);
    } catch (failure) {
      if (!mounted.current) return;
      if (accessLost(failure)) {
        setQueue(undefined);
        setError(
          'Доступ к отзывам завершился. Проверьте вход и права сотрудника.',
        );
      } else if (
        failure instanceof ApiError &&
        [404, 409].includes(failure.status)
      ) {
        setNotice('Отзыв уже недоступен для проверки.');
        load(queue.page);
      } else {
        setError(
          'Сервер не подтвердил решение. Обновите очередь перед повторной проверкой.',
        );
      }
    } finally {
      pending.current = false;
      if (mounted.current) setDeciding(false);
    }
  }
  return (
    <section className="panel" aria-labelledby="professional-reviews">
      <h2 id="professional-reviews" tabIndex={-1}>
        Отзывы о специалистах
      </h2>
      <button
        type="button"
        disabled={deciding || (!queue && !error)}
        onClick={() => {
          setNotice('');
          load(request.page);
        }}
      >
        Обновить очередь отзывов
      </button>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!queue && !error && <p role="status">Загружаем отзывы…</p>}
      {queue && (
        <>
          {!queue.items.length && <p>Отзывов на проверке нет.</p>}
          {queue.items.map((review) => (
            <article key={review.id} aria-labelledby={'review-' + review.id}>
              <h3 id={'review-' + review.id}>
                <Link href={'/professionals/' + review.profileId}>
                  {review.profileName}
                </Link>
              </h3>
              <p>
                {review.authorName} ·{' '}
                <time dateTime={review.createdAt}>
                  {date.format(new Date(review.createdAt))}
                </time>
              </p>
              <p>Оценка: {review.rating} из 5</p>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {review.text || 'Оценка без комментария'}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => void decide(review, 'approve')}
                >
                  {review.text ? 'Опубликовать отзыв' : 'Опубликовать оценку'}
                </button>
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => void decide(review, 'reject')}
                >
                  {review.text ? 'Отклонить отзыв' : 'Отклонить оценку'}
                </button>
              </div>
            </article>
          ))}
          {(queue.page > 1 || queue.hasMore) && (
            <nav aria-label="Страницы очереди отзывов" className="actions">
              <button
                type="button"
                disabled={deciding || queue.page <= 1}
                onClick={() => {
                  setNotice('');
                  load(queue.page - 1);
                }}
              >
                Предыдущая страница
              </button>
              <span>Страница {queue.page}</span>
              <button
                type="button"
                disabled={deciding || !queue.hasMore}
                onClick={() => {
                  setNotice('');
                  load(queue.page + 1);
                }}
              >
                Следующая страница
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
