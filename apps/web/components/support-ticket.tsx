'use client';
import { AccountEntryDialog } from './account-entry-link';
import { loginTitle } from './auth-dialog';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, OwnListingComplaintError } from '../lib/client';
import { useListingMark } from './use-listing-mark';
import styles from '../app/support/support.module.css';
import {
  isSupportTopic,
  supportTopics,
  supportUuid,
  type SupportTicket,
  type SupportTopic,
} from '../lib/support';

export function NewSupportTicket({
  signedIn = false,
  initialTopic,
  listingId,
  articles,
}: {
  signedIn?: boolean;
  initialTopic: SupportTopic;
  listingId?: string | undefined;
  articles: {
    title: string;
    answer: string;
    keywords: string;
    action?: { label: string; href: string };
  }[];
}) {
  const listingComplaint = initialTopic === 'complaint' && Boolean(listingId);
  const [topic, setTopic] = useState(initialTopic);
  const [sessionActive, setSessionActive] = useState(signedIn);
  const [loginOpen, setLoginOpen] = useState(false);
  const requiresLogin = topic === 'complaint' && !sessionActive;
  const complaintListing =
    topic === 'complaint' && sessionActive ? listingId : undefined;
  const { ownerStatus, retry } = useListingMark(complaintListing);
  const checkingOwner = Boolean(complaintListing) && ownerStatus !== 'other';
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const complaintReason = topic === 'complaint' && listingId ? reason : '';
  const complaintText = [complaintReason, message.trim()]
    .filter(Boolean)
    .join(' — ');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState('');
  const request = useRef<{ body: string; receipt: string } | null>(null);
  const sending = useRef(false);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const hints: Partial<Record<SupportTopic, string>> = {
    login: 'вход',
    listing: 'адрес',
    moderation: 'модерация',
    photos: 'фото',
    xml: 'фид',
    complaint: 'контакты',
  };
  const hint = hints[topic];
  const related = hint
    ? articles.filter((a) => a.keywords.includes(hint)).slice(0, 2)
    : [];
  useEffect(() => {
    if (accepted) confirmation.current?.focus();
  }, [accepted]);

  if (accepted)
    return (
      <section className="panel">
        <h2 ref={confirmation} tabIndex={-1}>
          {listingComplaint ? 'Жалоба принята' : 'Обращение принято'}
        </h2>
        <p>
          Мы получили обращение и поставили его в очередь. Сохраните личную
          ссылку и дождитесь ответа поддержки. По ссылке можно проверить ответ с
          любого устройства.
        </p>
        <p>
          <a href={'/support/status#' + accepted}>Открыть моё обращение</a>
        </p>
        <label>
          Личная ссылка
          <input
            readOnly
            value={window.location.origin + '/support/status#' + accepted}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      </section>
    );
  return (
    <>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            requiresLogin ||
            checkingOwner ||
            sending.current ||
            !complaintText ||
            (complaintReason === 'Другое' && !message.trim())
          )
            return;
          sending.current = true;
          setBusy(true);
          setError('');
          try {
            const payload = {
              topic,
              message: complaintText,
              ...(listingId ? { listingId } : {}),
            };
            const body = JSON.stringify(payload);
            if (request.current?.body !== body)
              request.current = { body, receipt: crypto.randomUUID() };
            const receipt = request.current.receipt;
            await api('v1/support/tickets', 'POST', { ...payload, receipt });
            setAccepted(receipt);
          } catch (err) {
            if (err instanceof OwnListingComplaintError) {
              setError(err.message);
              retry();
              return;
            }
            if (
              topic === 'complaint' &&
              err instanceof ApiError &&
              err.status === 401
            ) {
              setSessionActive(false);
              return;
            }
            setError(
              err instanceof ApiError && err.status === 429
                ? 'Слишком много обращений. Попробуйте через минуту.'
                : 'Не удалось подтвердить отправку. Текст сохранён в форме, попробуйте ещё раз.',
            );
          } finally {
            sending.current = false;
            setBusy(false);
          }
        }}
      >
        {!listingComplaint && (
          <label>
            Тема обращения
            <select
              value={topic}
              disabled={busy}
              onChange={(e) => {
                if (isSupportTopic(e.target.value)) setTopic(e.target.value);
              }}
            >
              {Object.entries(supportTopics).map(([key, name]) => (
                <option value={key} key={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {requiresLogin ? (
          <div>
            <p>Чтобы пожаловаться на объявление, войдите в аккаунт.</p>
            <button
              type="button"
              className="primary"
              onClick={() => setLoginOpen(true)}
            >
              Войти
            </button>
          </div>
        ) : checkingOwner ? (
          ownerStatus === 'owner' ? (
            <p role="status">
              Это ваше объявление. Жалобу можно подать только на чужое
              объявление.
            </p>
          ) : ownerStatus === 'loading' ? (
            <p role="status">Проверяем объявление…</p>
          ) : (
            <div>
              <p role="alert">Не удалось проверить объявление.</p>
              <button type="button" onClick={retry}>
                Повторить проверку
              </button>
            </div>
          )
        ) : (
          <>
            {topic === 'complaint' && listingId && (
              <label>
                Причина жалобы
                <select
                  value={reason}
                  disabled={busy}
                  onChange={(event) => setReason(event.target.value)}
                >
                  <option value="">Выберите причину</option>
                  {[
                    'Неверное описание',
                    'Неверные фотографии',
                    'Неверная цена',
                    'Неверный адрес',
                    'Не отвечают на звонки',
                    'Предлагают другой объект',
                    'Вымышленный объект',
                    'Уже продано или сдано',
                    'Подозрение на мошенничество',
                    'Приглашают в офис',
                    'Размещено без согласия собственника',
                    'Другое',
                  ].map((label) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
              </label>
            )}
            {related.map((a) => (
              <details key={a.title}>
                <summary>{a.title}</summary>
                <p>{a.answer}</p>
                {a.action && <Link href={a.action.href}>{a.action.label}</Link>}
              </details>
            ))}
            {listingId && (
              <p>
                К обращению прикреплено{' '}
                <Link href={'/listings/' + listingId}>объявление</Link>.
              </p>
            )}
            <label>
              Сообщение
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                maxLength={
                  2000 - (complaintReason ? complaintReason.length + 3 : 0)
                }
                required={!complaintReason || complaintReason === 'Другое'}
                disabled={busy}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button
              className="primary"
              disabled={
                busy ||
                !complaintText ||
                complaintText.length > 2000 ||
                (complaintReason === 'Другое' && !message.trim())
              }
            >
              {busy
                ? 'Отправляем…'
                : listingComplaint
                  ? 'Отправить жалобу'
                  : 'Отправить обращение'}
            </button>
          </>
        )}
      </form>
      {loginOpen && (
        <AccountEntryDialog
          title={loginTitle}
          onClose={() => setLoginOpen(false)}
          onAuthenticated={() => {
            setSessionActive(true);
            setLoginOpen(false);
          }}
        />
      )}
    </>
  );
}

export function TicketStatus() {
  const [request, setRequest] = useState(0);
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'intro' | 'missing' | 'error'
  >('loading');
  useEffect(() => {
    let active = true;
    let sequence = 0;
    const load = async () => {
      const seq = ++sequence;
      const key = window.location.hash.slice(1);
      setTicket(null);
      if (!supportUuid.test(key)) {
        setStatus(
          !key || key === 'page-top' || key === 'content' ? 'intro' : 'missing',
        );
        return;
      }
      setStatus('loading');
      try {
        const row = await api<SupportTicket>(
          'v1/support/tickets/status',
          'POST',
          { receipt: key },
        );
        if (active && seq === sequence) {
          setTicket(row);
          setStatus('ready');
        }
      } catch (err) {
        if (active && seq === sequence)
          setStatus(
            err instanceof ApiError && [400, 404].includes(err.status)
              ? 'missing'
              : 'error',
          );
      }
    };
    // The receipt occupies the fragment. Page shortcuts must not replace it.
    const jump = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>(
        'a[href="#page-top"], a[href="#content"]',
      );
      if (!link || !supportUuid.test(window.location.hash.slice(1))) return;
      const target = document.getElementById(link.hash.slice(1));
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView();
      const focus =
        target === document.body
          ? document.querySelector<HTMLElement>('a.skip')
          : target;
      focus?.focus({ preventScroll: true });
    };
    void load();
    document.addEventListener('click', jump);
    window.addEventListener('hashchange', load);
    return () => {
      active = false;
      document.removeEventListener('click', jump);
      window.removeEventListener('hashchange', load);
    };
  }, [request]);
  return (
    <section className="panel">
      {status === 'loading' && <p role="status">Проверяем обращение…</p>}
      {status === 'intro' && (
        <p role="status">
          Чтобы увидеть ответ, откройте личную ссылку. Она появилась на экране
          после отправки обращения.
        </p>
      )}
      {status === 'missing' && (
        <p role="alert">
          Обращение не найдено. Проверьте, что скопировали личную ссылку
          целиком.
        </p>
      )}
      {(status === 'intro' || status === 'missing') && (
        <Link className={styles.write} href="/support">
          В поддержку
        </Link>
      )}
      {status === 'error' && (
        <p role="alert">Не удалось проверить ответ. Попробуйте ещё раз.</p>
      )}
      {ticket && (
        <>
          <h2>{supportTopics[ticket.topic]}</h2>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {ticket.message}
          </p>
          <h3>Ответ поддержки</h3>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {ticket.reply ??
              'Обращение получено и находится в очереди. Дождитесь ответа поддержки — он появится здесь.'}
          </p>
        </>
      )}
      {(status === 'error' || (status === 'ready' && !ticket?.reply)) && (
        <button type="button" onClick={() => setRequest((n) => n + 1)}>
          Проверить ответ
        </button>
      )}
    </section>
  );
}
