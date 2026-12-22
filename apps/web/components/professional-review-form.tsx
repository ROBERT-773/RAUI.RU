'use client';

import { Star } from 'lucide-react';
import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { api, ApiError } from '../lib/client';
import { useAccountAction } from './use-account-action';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import styles from './professional-review-form.module.css';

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
const ratingPrompt = 'Выберите оценку от 1 до 5.';

type Draft = {
  profileId: string;
  rating: number;
  text: string;
  authorName: string;
  visibility: 'open' | 'collapsed' | 'new';
};
function useDraftState() {
  return useState<Draft | null>(null);
}
const DraftContext = createContext<ReturnType<typeof useDraftState> | null>(
  null,
);

export function ReviewDraftScope({ children }: { children: ReactNode }) {
  const state = useDraftState();
  return (
    <DraftContext.Provider value={state}>{children}</DraftContext.Provider>
  );
}

export function ProfessionalReviewForm({
  profileId,
  profileName,
  kind = 'agent',
  initiallyOpen = false,
}: {
  profileId: string;
  profileName?: string;
  kind?: 'agency' | 'agent';
  initiallyOpen?: boolean;
}) {
  const recipient = profileName?.trim();
  const recipientId = useId();
  const agency = kind === 'agency';
  const interactive = useSyncExternalStore(subscribe, onClient, onServer);
  const fallback = useDraftState();
  const [saved, save] = useContext(DraftContext) ?? fallback;
  const draft: Draft =
    saved?.profileId === profileId
      ? saved
      : {
          profileId,
          rating: 0,
          text: '',
          authorName: '',
          visibility: initiallyOpen ? 'open' : 'new',
        };
  const { visibility } = draft;
  const open = visibility === 'open';
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const ratingField = useRef<HTMLInputElement>(null);
  const { run, dialog } = useAccountAction(setNotice);

  useEffect(() => {
    function clear() {
      save(null);
      setNotice('');
    }
    function changed() {
      // The guest may sign in inside this very form to confirm their own review.
      if (!dialog) clear();
    }
    function storage(event: StorageEvent) {
      if (event.key === feedbackIdentityEvent) clear();
    }
    window.addEventListener('storage', storage);
    window.addEventListener('raui-session-changed', changed);
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('raui-session-changed', changed);
      window.removeEventListener('pagehide', clear);
    };
  }, [save, dialog]);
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
        onClick={() =>
          save({ ...draft, visibility: open ? 'collapsed' : 'open' })
        }
      >
        {open ? 'Свернуть форму' : 'Оставить отзыв'}
      </button>
      {dialog}
      {visibility !== 'new' && (
        <form
          key={profileId}
          className={styles.form}
          hidden={!open}
          method="post"
          onChange={() => {
            if (notice !== ratingPrompt) setNotice('');
          }}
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
              text
                ? 'Войдите, чтобы оставить отзыв'
                : 'Войдите, чтобы поставить оценку',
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
                  save((current) =>
                    current === saved
                      ? {
                          ...draft,
                          rating: 0,
                          text: '',
                          authorName: '',
                          visibility: 'open',
                        }
                      : current,
                  );
                } catch (error) {
                  if (error instanceof ApiError && error.status === 409)
                    setNotice(
                      agency
                        ? 'Вы уже оценили это агентство.'
                        : 'Вы уже оценили этого агента.',
                    );
                  else if (error instanceof ApiError && error.status === 403)
                    setNotice(
                      agency
                        ? 'Вы не можете оценить это агентство.'
                        : 'Вы не можете оценить этого агента.',
                    );
                  else throw error;
                } finally {
                  setBusy(false);
                }
              },
              () => (text ? message.current : submit.current),
            );
          }}
        >
          <p className={styles.rules}>
            Для отправки нужно войти в аккаунт. Оценить профиль можно один раз.
            Публикация возможна только после одобрения модератором. Рейтинг
            может быть скрыт.
          </p>
          <fieldset
            className={styles.score}
            aria-describedby={recipient ? recipientId : undefined}
            disabled={busy}
            onInvalid={(event) => {
              event.preventDefault();
              setNotice(ratingPrompt);
              ratingField.current?.focus();
            }}
            onChange={() => setNotice('')}
          >
            <legend>{agency ? 'Оцените агентство' : 'Оцените агента'}</legend>
            {recipient && (
              <p id={recipientId} className={styles.recipient}>
                {recipient}
              </p>
            )}
            <div className={styles.stars}>
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value} className={styles.star}>
                  <input
                    ref={value === 1 ? ratingField : undefined}
                    type="radio"
                    name="rating"
                    value={value}
                    checked={draft.rating === value}
                    onChange={() => save({ ...draft, rating: value })}
                    aria-label={value + ' из 5'}
                    required
                  />
                  <span aria-hidden="true">
                    <Star size={30} strokeWidth={1.7} />
                  </span>
                </label>
              ))}
            </div>
            {notice === ratingPrompt && (
              <p role="alert" className={styles.prompt}>
                {ratingPrompt}
              </p>
            )}
          </fieldset>
          <label>
            Отзыв (необязательно)
            <textarea
              ref={message}
              name="text"
              value={draft.text}
              onChange={(event) =>
                save({ ...draft, text: event.currentTarget.value })
              }
              maxLength={2000}
              rows={4}
              readOnly={busy}
            />
          </label>
          <label>
            Подпись (необязательно)
            <input
              name="authorName"
              value={draft.authorName}
              onChange={(event) =>
                save({ ...draft, authorName: event.currentTarget.value })
              }
              maxLength={80}
              readOnly={busy}
              placeholder="Ваше имя"
            />
          </label>
          <button ref={submit} type="submit" disabled={!interactive || busy}>
            Отправить оценку
          </button>
          <p role="status" className={styles.notice}>
            {notice !== ratingPrompt && notice}
          </p>
        </form>
      )}
    </div>
  );
}
