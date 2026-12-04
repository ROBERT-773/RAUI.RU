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
import { formatListingPrice } from '../lib/labels';
import { reportListingEvent } from '../lib/listing-event';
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
  long_rent: [
    'Когда можно заселиться?',
    'Какие коммунальные платежи входят в стоимость?',
  ],
  short_rent: ['Свободны ли нужные даты?', 'Во сколько заезд и выезд?'],
};

export default function SellerContact({
  id,
  listing,
  callsAllowed,
  messagesAllowed,
  countReveal = true,
  inline = false,
}: {
  id: string;
  listing?: ContactListing | undefined;
  callsAllowed: boolean;
  messagesAllowed: boolean;
  countReveal?: boolean;
  inline?: boolean;
}) {
  const [contact, setContact] = useState<{
    phones: string[];
    messagesAllowed: boolean;
  } | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [phoneNotice, setPhoneNotice] = useState('');
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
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

  async function openMessage() {
    const trigger = writeButton.current;
    setChecking(true);
    setNotice('');
    try {
      const session = await api<{ id: string }>('v1/auth/me');
      if (!session?.id)
        throw new Error('Не удалось проверить вход. Попробуйте ещё раз.');
      if (!trigger?.isConnected) return;
      if (composerOwner.current !== session.id) {
        setDraft('');
        setThread('');
        attempt.current = null;
        composerOwner.current = session.id;
      }
      setOpen(true);
    } catch (error) {
      if (error instanceof TypeError)
        throw new Error(
          'Не удалось проверить вход. Проверьте соединение и попробуйте ещё раз.',
          { cause: error },
        );
      throw error;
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
      setPhoneNotice(
        current.phones.length
          ? ''
          : 'Продавец отключил звонки по этому объявлению.',
      );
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
    if (!submit.current || !draft.trim() || sending) return;
    void run(
      submit.current,
      'Войдите, чтобы написать продавцу',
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
        setNotice('Вы вошли. Проверьте текст и нажмите «Отправить сообщение».');
        return input.current;
      },
    );
  }

  return (
    <div className={inline ? `${styles.stack} ${styles.inline}` : styles.stack}>
      {callsAllowed && !contact && (
        <button
          className={styles.action}
          type="button"
          disabled={revealing}
          onClick={(event) => {
            restorePhoneFocus.current = event.detail === 0;
            void reveal();
          }}
        >
          {revealing ? 'Загрузка…' : 'Позвонить'}
        </button>
      )}
      {Boolean(contact?.phones.length) && (
        <div
          className={styles.numbers}
          role="group"
          aria-label="Телефоны для связи"
        >
          {contact?.phones.map((phone, index) => (
            <a
              key={phone}
              ref={index === 0 ? firstPhone : undefined}
              href={'tel:' + phone}
              aria-label={'Телефон ' + (index + 1) + ' · ' + phone}
              onClick={() =>
                track({ type: 'contact_initiated', listingId: id })
              }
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
          onClick={(event) =>
            void run(event, 'Войдите, чтобы написать продавцу', openMessage)
          }
        >
          {checking ? 'Проверяем вход…' : 'Написать'}
        </button>
      )}
      {!open && notice && <small role="status">{notice}</small>}
      {open && (
        <dialog
          ref={popup}
          id={popupId}
          className={styles.popup}
          aria-label="Написать продавцу"
          onCancel={(event) => {
            event.preventDefault();
            if (!sending) setOpen(false);
          }}
        >
          <div className={styles.header}>
            <strong>Написать продавцу</strong>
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
              Сообщение продавцу
              <textarea
                ref={input}
                value={draft}
                required
                readOnly={sending}
                rows={3}
                maxLength={4000}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <button
              className={styles.action}
              ref={submit}
              type="submit"
              disabled={sending || !draft.trim()}
            >
              {sending ? 'Отправляем…' : 'Отправить сообщение'}
            </button>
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
