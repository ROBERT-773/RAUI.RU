'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, ApiError } from '../lib/client';
import { useAccountAction } from './use-account-action';

const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;
const reviewNotices = {
  approved: 'Ваш отзыв опубликован.',
  rejected: 'Модератор отклонил этот отзыв.',
  pending: 'Отзыв отправлен на модерацию.',
};
const ratingNotices = {
  approved: 'Ваша оценка опубликована.',
  rejected: 'Модератор отклонил эту оценку.',
  pending: 'Оценка отправлена на модерацию.',
};

export function ProfessionalReviewForm({
  profileId,
  initiallyOpen = false,
}: {
  profileId: string;
  initiallyOpen?: boolean;
}) {
  const interactive = useSyncExternalStore(subscribe, onClient, onServer);
  const [visibility, setVisibility] = useState<'new' | 'open' | 'collapsed'>(
    initiallyOpen ? 'open' : 'new',
  );
  const open = visibility === 'open';
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const ratingField = useRef<HTMLSelectElement>(null);
  const { run, dialog } = useAccountAction(setNotice);
  useEffect(() => {
    if (!initiallyOpen || !interactive) return;
    const frame = requestAnimationFrame(() => {
      ratingField.current?.focus({ preventScroll: true });
      ratingField.current?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [initiallyOpen, interactive]);
  return (
    <div id="professional-review-form">
      <button
        type="button"
        disabled={!interactive || busy}
        aria-expanded={open}
        onClick={() => setVisibility(open ? 'collapsed' : 'open')}
      >
        {open ? 'Свернуть форму' : 'Оставить отзыв'}
      </button>
      {dialog}
      {visibility !== 'new' && (
        <form
          key={profileId}
          hidden={!open}
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!interactive || !submit.current || busy) return;
            const form = event.currentTarget;
            const data = new FormData(form);
            const text = String(data.get('text') ?? '').trim();
            const notices = text ? reviewNotices : ratingNotices;
            const rating = Number(data.get('rating')),
              authorName = String(data.get('authorName') ?? '').trim();
            void run(
              submit.current,
              'Войдите, чтобы оставить отзыв',
              async () => {
                setBusy(true);
                setNotice('');
                try {
                  const result = await api<{
                    state: 'pending' | 'approved' | 'rejected';
                  }>(
                    'v1/search/professionals/' +
                      encodeURIComponent(profileId) +
                      '/reviews',
                    'POST',
                    {
                      rating,
                      ...(text && { text }),
                      ...(authorName && { authorName }),
                    },
                    { requireSession: true },
                  );
                  setNotice(notices[result.state]);
                  form.reset();
                } catch (error) {
                  if (error instanceof ApiError && error.status === 409)
                    setNotice('Вы уже оценили этого специалиста.');
                  else if (error instanceof ApiError && error.status === 403)
                    setNotice('Вы не можете оставить отзыв об этом профиле.');
                  else throw error;
                } finally {
                  setBusy(false);
                }
              },
              () => (text ? message.current : submit.current),
            );
          }}
        >
          <label>
            Оценка
            <select ref={ratingField} name="rating" required defaultValue="">
              <option value="" disabled>
                Выберите оценку
              </option>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {value} из 5
                </option>
              ))}
            </select>
          </label>
          <label>
            Отзыв (необязательно)
            <textarea ref={message} name="text" maxLength={2000} rows={4} />
          </label>
          <label>
            Подпись (необязательно)
            <input
              name="authorName"
              maxLength={80}
              placeholder="Пользователь RAUI"
            />
          </label>
          <button ref={submit} type="submit" disabled={!interactive || busy}>
            Отправить оценку
          </button>
          <p role="status">{notice}</p>
        </form>
      )}
    </div>
  );
}
