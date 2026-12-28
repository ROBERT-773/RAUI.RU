'use client';

import Link from 'next/link';
import Image from 'next/image';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { api, ApiError } from '../lib/client';
import type {
  OwnedProfessionalReview,
  ProfessionalReviewAppeal,
  ProfessionalReviewPage,
} from '../lib/professional-reviews';
import { ListingRowMenu, RowAction } from './listing-row-actions';
import { InitialAvatar } from './professional-identity';
import s from './professional-owner-reviews.module.css';

const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
const ratings = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const appealStatus = {
  pending: 'Жалоба на рассмотрении',
  dismissed: 'Жалоба отклонена',
  removed: 'Отзыв удалён',
} as const;

function Stars({ value }: { value: number }) {
  return (
    <span className={s.stars} aria-hidden="true">
      ★★★★★
      <span style={{ width: value * 20 + '%' }}>★★★★★</span>
    </span>
  );
}

function AppealResult({
  appeal,
  opened,
  setOpened,
}: {
  appeal: ProfessionalReviewAppeal;
  opened: boolean;
  setOpened: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <section
      className={s.case}
      aria-label="Статус жалобы"
      data-state={appeal.state}
    >
      <div className={s.caseHead}>
        <strong>{appealStatus[appeal.state]}</strong>
        <button
          type="button"
          aria-expanded={opened}
          aria-controls={id}
          onClick={() => setOpened(!opened)}
        >
          {opened ? 'Свернуть' : 'Подробнее'}
        </button>
      </div>
      <div id={id} hidden={!opened} className={s.caseDetails}>
        <p>
          <strong>Причина жалобы</strong>
          <br />
          {appeal.reason}
        </p>
        {appeal.explanation ? (
          <p>
            <strong>Ответ поддержки</strong>
            <br />
            {appeal.explanation}
          </p>
        ) : (
          <p>Пояснение появится после рассмотрения жалобы.</p>
        )}
      </div>
    </section>
  );
}

function ReviewDraft({
  mode,
  review,
  path,
  onSaved,
  onUpdate,
  onCancel,
}: {
  mode: 'reply' | 'appeal';
  review: OwnedProfessionalReview;
  path: string;
  onSaved: (review: OwnedProfessionalReview) => void;
  onUpdate: (review: OwnedProfessionalReview) => void;
  onCancel: () => void;
}) {
  const appeal = mode === 'appeal';
  const [draft, setDraft] = useState(
    appeal ? '' : (review.ownerReply?.text ?? ''),
  );
  const [version, setVersion] = useState(review.ownerReply?.version ?? 0);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  const submitting = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    active.current = true;
    const node = dialog.current;
    if (node && !node.open) {
      if (typeof node.showModal === 'function') node.showModal();
      else node.open = true;
    }
    field.current?.focus();
    return () => {
      active.current = false;
      if (node?.open && typeof node.close === 'function') node.close();
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || blocked || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await api<OwnedProfessionalReview>(
        path + '/' + mode,
        appeal ? 'POST' : 'PATCH',
        appeal ? { reason: text } : { text, version },
        { requireSession: true },
      );
      if (active.current) onSaved(saved);
    } catch (failure) {
      if (!active.current) return;
      const conflict = failure instanceof ApiError && failure.status === 409;
      const unknownResult =
        failure instanceof TypeError ||
        (failure instanceof ApiError && failure.status >= 500);
      if (conflict || unknownResult) {
        const latest = await api<OwnedProfessionalReview>(path).catch(
          () => undefined,
        );
        if (!active.current) return;
        if (latest) {
          if (
            (appeal ? latest.appeal?.reason : latest.ownerReply?.text) === text
          ) {
            onSaved(latest);
            return;
          }
          if (latest.appeal?.state === 'removed' || (appeal && latest.appeal)) {
            setBlocked(true);
            setError(
              latest.appeal?.state === 'removed'
                ? 'Отзыв уже удалён. Введённый текст остался в поле.'
                : 'Жалоба уже отправлена. Введённый текст остался в поле.',
            );
            return;
          }
          if (!appeal && (latest.ownerReply?.version ?? 0) !== version) {
            onUpdate(latest);
            setVersion(latest.ownerReply?.version ?? 0);
            setError(
              'Сохранённый ответ изменился. Сверьте его с введённым текстом и подтвердите правку ещё раз.',
            );
            return;
          }
        }
      }
      setError(
        appeal
          ? 'Не удалось отправить жалобу. Текст остался в поле.'
          : 'Не удалось опубликовать ответ. Текст остался в поле.',
      );
    } finally {
      submitting.current = false;
      if (active.current) setBusy(false);
    }
  }

  const form = (
    <form className={s.draft} onSubmit={(event) => void submit(event)}>
      {appeal && <h3 id={heading}>Обжаловать отзыв</h3>}
      <label>
        {appeal ? 'Причина жалобы' : 'Публичный ответ'}
        <textarea
          ref={field}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={3}
          maxLength={1500}
          required
          readOnly={busy}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className={s.actions}>
        <button
          className={s.mainAction}
          type="submit"
          disabled={busy || blocked || !draft.trim()}
        >
          {appeal ? 'Отправить жалобу' : 'Опубликовать ответ'}
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );

  return appeal ? (
    <dialog
      ref={dialog}
      className={s.appealDialog}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      {form}
    </dialog>
  ) : (
    form
  );
}

function ReviewCard({
  review,
  path,
  agency,
  hidden,
  onUpdate,
  announce,
}: {
  review: OwnedProfessionalReview;
  path: string;
  agency: boolean;
  hidden: boolean;
  onUpdate: (review: OwnedProfessionalReview) => void;
  announce: (message: string) => void;
}) {
  const [draft, setDraft] = useState<'reply' | 'appeal'>();
  const [appealOpen, setAppealOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const restore = useRef(false);
  const removed = review.appeal?.state === 'removed';
  const hasText = Boolean(review.text.trim());

  useEffect(() => {
    if (!draft && restore.current) {
      restore.current = false;
      (menu.current?.querySelector('button') ?? card.current)?.focus({
        preventScroll: true,
      });
    }
  }, [draft]);

  function close() {
    restore.current = true;
    setDraft(undefined);
  }

  return (
    <article ref={card} className={s.review} hidden={hidden} tabIndex={-1}>
      <header className={s.reviewHead}>
        <div>
          <h3>{review.authorName}</h3>
          <time className={s.date} dateTime={review.createdAt}>
            {dates.format(new Date(review.createdAt))}
          </time>
        </div>
        {!removed && (
          <>
            <span
              className={s.score}
              aria-label={'Оценка ' + review.rating + ' из 5'}
              role="img"
            >
              <Stars value={review.rating} />
            </span>
            {(hasText || !review.appeal) && (
              <div className={s.menu} ref={menu}>
                <ListingRowMenu
                  name={(hasText ? 'отзыв ' : 'оценка ') + review.authorName}
                >
                  {hasText && (
                    <RowAction
                      menu
                      icon="edit"
                      title={review.ownerReply ? 'Изменить ответ' : 'Ответить'}
                      name={review.authorName}
                      disabled={Boolean(draft)}
                      onClick={() => setDraft('reply')}
                    />
                  )}
                  {!review.appeal && (
                    <RowAction
                      menu
                      icon="flag"
                      title="Обжаловать"
                      name={review.authorName}
                      disabled={Boolean(draft)}
                      onClick={() => setDraft('appeal')}
                    />
                  )}
                </ListingRowMenu>
              </div>
            )}
          </>
        )}
      </header>
      {!removed && (
        <p className={s.text}>
          {hasText ? review.text : 'Оценка без комментария'}
        </p>
      )}
      {review.ownerReply && !removed && (
        <div className={s.reply}>
          <h4>{agency ? 'Ответ агентства' : 'Ответ риелтора'}</h4>
          <p className={s.text}>{review.ownerReply.text}</p>
        </div>
      )}
      {draft && (
        <ReviewDraft
          mode={draft}
          review={review}
          path={path}
          onUpdate={onUpdate}
          onCancel={close}
          onSaved={(saved) => {
            onUpdate(saved);
            announce(
              draft === 'reply' ? 'Ответ опубликован.' : 'Жалоба отправлена.',
            );
            if (draft === 'appeal') setAppealOpen(true);
            close();
          }}
        />
      )}
      {review.appeal && (
        <AppealResult
          appeal={review.appeal}
          opened={appealOpen}
          setOpened={setAppealOpen}
        />
      )}
    </article>
  );
}

export default function ProfessionalOwnerReviews({
  profile,
  agency,
  imageUnavailable,
  onImageError,
  children,
}: {
  imageUnavailable?: boolean;
  onImageError?: () => void;
  profile: {
    id: string;
    imageId?: string | null;
    name: string;
    published: boolean;
    visible?: boolean;
    showRating?: boolean;
  } | null;
  agency: boolean;
  children: ReactNode;
}) {
  type Page = ProfessionalReviewPage<OwnedProfessionalReview>;
  const id = profile?.id;
  const [result, setResult] = useState<{ id: string; page: Page }>();
  const [request, setRequest] = useState({ page: 1 });
  const [settled, setSettled] = useState<{
    id: string;
    request: { page: number };
    failed: boolean;
  }>();
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState('');
  const reviewRegion = useId();
  const listId = useId();
  const data = result?.id === id ? result?.page : undefined;
  const ready = settled?.id === id && settled?.request === request;
  const path =
    'v1/account/professional-reviews/' + encodeURIComponent(id ?? '');

  useEffect(() => {
    if (!id) return;
    let active = true;
    api<Page>(path + '?page=' + request.page)
      .then((page) => {
        if (!active) return;
        setResult((previous) => ({
          id,
          page: {
            ...page,
            items:
              request.page === 1 || previous?.id !== id
                ? page.items
                : [
                    ...new Map(
                      [...previous.page.items, ...page.items].map((item) => [
                        item.id,
                        item,
                      ]),
                    ).values(),
                  ],
          },
        }));
        setSettled({ id, request, failed: false });
      })
      .catch(() => {
        if (active) setSettled({ id, request, failed: true });
      });
    return () => {
      active = false;
    };
  }, [id, path, request]);

  return (
    <>
      {profile && (
        <section className={s.profileSummary} aria-label="Публичная карточка">
          {!agency &&
            (profile.imageId && !imageUnavailable ? (
              <Image
                onError={onImageError}
                className={s.profilePhoto}
                src={
                  '/api/v1/search/professional-profile/image/' +
                  encodeURIComponent(profile.imageId)
                }
                alt=""
                width={72}
                height={72}
                unoptimized
              />
            ) : (
              <InitialAvatar name={profile.name} />
            ))}
          <div className={s.identity}>
            <h2>{profile.name}</h2>
            <span className={s.visibility}>
              {profile.published && profile.visible !== false
                ? 'Опубликовано'
                : 'Не опубликовано'}
            </span>
            <a className={s.ratingSummary} href={'#' + reviewRegion}>
              {data?.rating != null && (
                <>
                  <Stars value={data.rating} />
                  <strong>{ratings.format(data.rating)} из 5</strong>
                </>
              )}
              {data?.writtenReviewCount !== undefined && (
                <span>Оценки ({data.reviewCount.toLocaleString('ru-RU')})</span>
              )}
              <span>
                {data
                  ? 'Отзывы (' +
                    (
                      data.writtenReviewCount ?? data.reviewCount
                    ).toLocaleString('ru-RU') +
                    ')'
                  : 'Отзывы клиентов'}
              </span>
            </a>
            {profile.published && profile.showRating === false && (
              <p className={s.ratingVisibility}>
                Общий рейтинг скрыт на сайте.
              </p>
            )}
          </div>
        </section>
      )}
      {children}
      {profile && (
        <section className={s.reviews} aria-labelledby={reviewRegion}>
          <header className={s.heading}>
            <h2 id={reviewRegion} tabIndex={-1}>
              Отзывы клиентов
            </h2>
            <div className={s.actions}>
              {((data?.items.length ?? 0) > 2 || data?.hasMore) && (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? 'Свернуть отзывы' : 'Все отзывы'}
                </button>
              )}
              {profile.published && profile.visible !== false && (
                <Link
                  href={
                    '/professionals/' + profile.id + '#professional-reviews'
                  }
                >
                  Как на сайте
                </Link>
              )}
            </div>
          </header>
          {notice && <p role="status">{notice}</p>}
          {!ready && <p role="status">Загружаем отзывы…</p>}
          {ready && settled?.failed && (
            <div>
              <p role="alert">Не удалось загрузить отзывы.</p>
              <button
                type="button"
                onClick={() => setRequest({ page: request.page })}
              >
                Повторить загрузку
              </button>
            </div>
          )}
          {ready && !settled?.failed && !data?.items.length && (
            <p>Отзывов пока нет.</p>
          )}
          <div className={s.list} id={listId}>
            {data?.items.map((review, index) => (
              <ReviewCard
                key={review.id}
                review={review}
                path={path + '/' + encodeURIComponent(review.id)}
                agency={agency}
                hidden={!expanded && index >= 2}
                announce={setNotice}
                onUpdate={(saved) =>
                  setResult((current) =>
                    current
                      ? {
                          ...current,
                          page: {
                            ...current.page,
                            items: current.page.items.map((row) =>
                              row.id === saved.id ? saved : row,
                            ),
                          },
                        }
                      : current,
                  )
                }
              />
            ))}
          </div>
          {expanded && data?.hasMore && ready && !settled?.failed && (
            <button
              type="button"
              onClick={() => setRequest({ page: data.page + 1 })}
            >
              Показать ещё отзывы
            </button>
          )}
        </section>
      )}
    </>
  );
}
