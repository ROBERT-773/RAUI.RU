'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import { api, ApiError } from '../lib/client';
import { useAccountAction } from './use-account-action';

const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

export function ProfessionalReviewForm({ profileId }: { profileId: string }) {
  const interactive = useSyncExternalStore(subscribe, onClient, onServer);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const { run, dialog } = useAccountAction(setNotice);
  return (
    <div>
      <button
        type="button"
        disabled={!interactive || busy}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Оставить отзыв
      </button>
      {dialog}
      {open && (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!submit.current || busy) return;
            const form = event.currentTarget;
            const data = new FormData(form);
            const text = String(data.get('text') ?? '').trim();
            if (!text) {
              setNotice('Напишите текст отзыва.');
              message.current?.focus();
              return;
            }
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
                    { rating, text, ...(authorName && { authorName }) },
                    { requireSession: true },
                  );
                  setNotice(
                    result.state === 'approved'
                      ? 'Ваш отзыв опубликован.'
                      : result.state === 'rejected'
                        ? 'Модератор отклонил этот отзыв.'
                        : 'Отзыв отправлен на модерацию.',
                  );
                  form.reset();
                } catch (error) {
                  if (error instanceof ApiError && error.status === 409)
                    setNotice('У вас уже есть отзыв об этом специалисте.');
                  else if (error instanceof ApiError && error.status === 403)
                    setNotice('Вы не можете оставить отзыв об этом профиле.');
                  else throw error;
                } finally {
                  setBusy(false);
                }
              },
              () => message.current,
            );
          }}
        >
          <label>
            Оценка
            <select name="rating" required defaultValue="">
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
            Отзыв
            <textarea
              ref={message}
              name="text"
              required
              maxLength={2000}
              rows={4}
            />
          </label>
          <label>
            Подпись (необязательно)
            <input
              name="authorName"
              maxLength={80}
              placeholder="Пользователь RAUI"
            />
          </label>
          <button ref={submit} type="submit" disabled={busy}>
            Отправить отзыв
          </button>
          <p role="status">{notice}</p>
        </form>
      )}
    </div>
  );
}
