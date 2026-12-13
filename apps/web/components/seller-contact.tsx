'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { api, ApiError, track } from '../lib/client';
import { formatListingPrice, listingContactCopy } from '../lib/labels';
import { reportListingEvent } from '../lib/listing-event';
import { trackInteraction } from '../lib/analytics';
import { recordStatisticsGoal } from '../lib/metrika';
import { useAccountAction } from './use-account-action';
import styles from './seller-contact.module.css';

export type ContactListing = {
  title: string;
  address: string;
  price: number | string;
  dealType: string;
};

const questions: Record<string, string[]> = {
  sale: ['Когда можно посмотреть объект?', 'Возможна ли покупка в ипотеку?'],
  long_rent: ['Ещё сдаёте?', 'Хочу посмотреть', 'Свяжитесь со мной'],
  short_rent: ['Свободны ли нужные даты?', 'Во сколько заезд и выезд?'],
};
const signInMessage =
  'Войдите на РАУИ, чтобы отправить вопрос и получить ответ автора в чате';

export default function SellerContact({
  id,
  listing,
  callsAllowed,
  messagesAllowed,
  countReveal = true,
}: {
  id: string;
  listing?: ContactListing | undefined;
  callsAllowed: boolean;
  messagesAllowed: boolean;
  countReveal?: boolean;
}) {
  const contactCopy = listingContactCopy(listing?.dealType);
  const [contact, setContact] = useState<{
    phones: string[];
    messagesAllowed: boolean;
  } | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [phoneNotice, setPhoneNotice] = useState('');
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [access, setAccess] = useState<'guest' | 'pending' | 'ready'>('guest');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [thread, setThread] = useState('');
  const { run, dialog: signIn } = useAccountAction(setNotice);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const popup = useRef<HTMLDialogElement>(null);
  const writeButton = useRef<HTMLButtonElement>(null);
  const firstPhone = useRef<HTMLAnchorElement>(null);
  const restorePhoneFocus = useRef(false);
  const composerOwner = useRef('');
  const input = useRef<HTMLTextAreaElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const canWrite = contact?.messagesAllowed ?? messagesAllowed;

  useLayoutEffect(() => {
    const node = popup.current;
    if (!node || !open) return;
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    const trigger = writeButton.current;
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useLayoutEffect(() => {
    if (restorePhoneFocus.current && contact?.phones.length) {
      restorePhoneFocus.current = false;
      firstPhone.current?.focus({ preventScroll: true });
    }
  }, [contact]);

  function clearDraft() {
    setDraft('');
    setThread('');
    attempt.current = null;
  }

  async function checkSession(afterSignIn = false) {
    const session = await api<{
      id: string;
      registration_approval_state?: string;
    }>('v1/auth/me');
    if (!session?.id)
      throw new Error('Не удалось проверить вход. Попробуйте ещё раз.');
    if (composerOwner.current && composerOwner.current !== session.id)
      clearDraft();
    composerOwner.current = session.id;
    if (session.registration_approval_state === 'pending') {
      setAccess('pending');
    } else {
      setAccess('ready');
      if (afterSignIn)
        setNotice('Вы вошли. Проверьте текст и нажмите «Отправить сообщение».');
    }
  }

  async function openMessage() {
    const trigger = writeButton.current;
    setChecking(true);
    setNotice('');
    try {
      await checkSession();
      if (trigger?.isConnected) setOpen(true);
    } catch (error) {
      if (!trigger?.isConnected) return;
      if (error instanceof ApiError && error.status === 401) {
        if (composerOwner.current) clearDraft();
        composerOwner.current = '';
        setAccess('guest');
        setOpen(true);
      } else {
        setNotice(
          error instanceof TypeError
            ? 'Не удалось проверить вход. Проверьте соединение и попробуйте ещё раз.'
            : (error as Error).message,
        );
      }
    } finally {
      setChecking(false);
    }
  }

  async function reveal() {
    setRevealing(true);
    try {
      const current = await api<NonNullable<typeof contact>>(
        'v1/listings/' + id + '/public/contact',
      );
      setContact(current);
      setPhoneNotice(current.phones.length ? '' : contactCopy.callsDisabled);
      if (countReveal && current.phones.length)
        void reportListingEvent(id, 'contact_reveal', crypto.randomUUID());
    } catch (error) {
      setPhoneNotice((error as Error).message);
    } finally {
      setRevealing(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (access !== 'ready' || !submit.current || !draft.trim() || sending)
      return;
    void run(
      submit.current,
      signInMessage,
      async () => {
        setSending(true);
        setNotice('');
        try {
          if (attempt.current?.body !== draft)
            attempt.current = { body: draft, key: crypto.randomUUID() };
          const receipt = await api<{ threadId: string }>(
            'v1/account/inquiries/' + id,
            'POST',
            { body: draft },
            {
              requireSession: true,
              idempotencyKey: attempt.current.key,
            },
          );
          recordStatisticsGoal('message_sent');
          track({ type: 'contact_initiated', listingId: id });
          attempt.current = null;
          setThread(receipt.threadId);
          setDraft('');
          setNotice('Сообщение отправлено. Переписка доступна в аккаунте.');
        } catch (error) {
          if (error instanceof ApiError) throw error;
          throw new Error(
            'Ответ не получен. Проверьте соединение и повторите отправку.',
            { cause: error },
          );
        } finally {
          setSending(false);
        }
      },
      () => {
        void checkSession(true).catch((error: Error) => {
          setAccess('guest');
          setNotice(error.message);
        });
        return input.current;
      },
    );
  }

  return (
    <div className={styles.stack}>
      {callsAllowed && !contact && (
        <button
          className={styles.action}
          type="button"
          disabled={revealing}
          onClick={(event) => {
            trackInteraction('listing', 'contact_click', id);
            restorePhoneFocus.current = event.detail === 0;
            void reveal();
          }}
        >
          {revealing ? 'Загрузка…' : 'Показать телефон'}
        </button>
      )}
      {Boolean(contact?.phones.length) && (
        <div
          className={`${styles.numbers} ym-hide-content`}
          role="group"
          aria-label="Телефоны для связи"
        >
          {contact?.phones.map((phone, index) => (
            <a
              key={phone}
              ref={index === 0 ? firstPhone : undefined}
              href={'tel:' + phone}
              aria-label={'Телефон ' + (index + 1) + ' · ' + phone}
              onClick={() => {
                trackInteraction('listing', 'contact_click', id);
                track({ type: 'contact_initiated', listingId: id });
                if (countReveal)
                  void reportListingEvent(
                    id,
                    'call_click',
                    crypto.randomUUID(),
                  );
              }}
            >
              {phone.replace(
                /^(\+7)(\d{3})(\d{3})(\d{2})(\d{2})$/,
                '$1 $2 $3-$4-$5',
              )}
            </a>
          ))}
        </div>
      )}
      {phoneNotice && <small role="status">{phoneNotice}</small>}
      {canWrite && (
        <button
          className={styles.action}
          ref={writeButton}
          type="button"
          aria-haspopup="dialog"
          aria-controls={open ? popupId : undefined}
          aria-busy={checking}
          disabled={checking}
          onClick={() => {
            trackInteraction('listing', 'contact_click', id);
            void openMessage();
          }}
        >
          {checking ? 'Проверяем вход…' : 'Написать автору'}
        </button>
      )}
      {!open && notice && <small role="status">{notice}</small>}
      {open && (
        <dialog
          ref={popup}
          id={popupId}
          className={styles.popup}
          aria-label="Написать автору"
          onCancel={(event) => {
            event.preventDefault();
            if (!sending) setOpen(false);
          }}
        >
          <div className={styles.header}>
            <strong>Написать автору</strong>
            <button
              type="button"
              disabled={sending}
              aria-label="Закрыть сообщение"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>
          {listing && (
            <div className={styles.summary}>
              <strong>{listing.title}</strong>
              <span>{listing.address}</span>
              <span>{formatListingPrice(listing.price, listing.dealType)}</span>
            </div>
          )}
          <form onSubmit={send}>
            {access === 'guest' && (
              <p className={styles.signInHint}>{signInMessage}</p>
            )}
            {access === 'pending' && (
              <p className={styles.signInHint}>
                Аккаунт на проверке. Отправка станет доступна после одобрения.
              </p>
            )}
            <div className={styles.questions}>
              {(
                questions[listing?.dealType ?? ''] ?? ['Объявление актуально?']
              ).map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setDraft(question);
                    input.current?.focus();
                  }}
                >
                  {question}
                </button>
              ))}
            </div>
            <label>
              {contactCopy.message}
              <textarea
                ref={input}
                className="ym-hide-content ym-disable-keys"
                value={draft}
                required
                readOnly={sending}
                rows={3}
                maxLength={4000}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            {access === 'ready' && (
              <button
                className={styles.action}
                ref={submit}
                type="submit"
                disabled={sending || !draft.trim()}
              >
                {sending ? 'Отправляем…' : 'Отправить сообщение'}
              </button>
            )}
            {access === 'pending' && (
              <a className={styles.action} href="/account">
                Проверить статус в кабинете
              </a>
            )}
            {access === 'guest' && (
              <button
                className={styles.action}
                type="button"
                onClick={(event) =>
                  void run(event, signInMessage, checkSession)
                }
              >
                Войти
              </button>
            )}
          </form>
          {notice && <p role="status">{notice}</p>}
          {thread && (
            <a
              href={
                '/account?tab=messages&thread=' + encodeURIComponent(thread)
              }
            >
              Открыть переписку
            </a>
          )}
        </dialog>
      )}
      {signIn}
    </div>
  );
}
