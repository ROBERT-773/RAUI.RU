'use client';

import { Button } from '@raui/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { phoneCodeHint } from '../lib/phone-code-hint';
import SignInHelp from './sign-in-help';
import modal from './beta-invitation.module.css';
import styles from './phone-sign-in.module.css';

type CodeDialogProps = {
  channel: 'phone' | 'email';
  destination: string;
  delivery: 'accepted' | 'unknown' | 'unavailable';
  resendAfter: string;
  expiresAt: string;
  verifying: boolean;
  sending: boolean;
  uncertainResend: boolean;
  error: string;
  verificationFailed: boolean;
  onConfirm: (code: string) => void;
  onResend: () => void;
  onClose: () => void;
};

export function CodeDialog({
  channel,
  destination,
  delivery,
  resendAfter,
  expiresAt,
  verifying,
  sending,
  uncertainResend,
  error,
  verificationFailed,
  onConfirm,
  onResend,
  onClose,
}: CodeDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const attempted = useRef('');
  const [digits, setDigits] = useState('');
  const [caret, setCaret] = useState(0);
  const title = useId();
  const hint = useId();
  const problem = useId();
  const deadline = Date.parse(resendAfter);
  const expiration = Date.parse(expiresAt);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = now >= expiration;
  const inputBlocked = verifying || sending || uncertainResend || expired;
  const smsStatus = channel === 'phone' && !expired && !uncertainResend;
  const waitingForSms = smsStatus && !error && !verifying && !sending;
  const busyMessage = verifying
    ? 'Проверяем код…'
    : sending
      ? 'Запрашиваем код…'
      : '';
  useEffect(() => {
    if (!Number.isFinite(deadline) || deadline <= Date.now()) return;
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(tick);
    }, 500);
    return () => window.clearInterval(tick);
  }, [deadline]);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer =
      expiration > Date.now()
        ? window.setTimeout(refresh, expiration - Date.now() + 1)
        : undefined;
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [expiration]);
  useEffect(() => {
    const node = dialog.current!;
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    field.current?.focus();
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
    };
  }, []);
  useEffect(() => {
    if (verificationFailed && !verifying) {
      attempted.current = '';
      if (field.current) {
        field.current.form?.reset();
        field.current.focus();
      }
    }
  }, [verificationFailed, verifying]);
  function change(input: HTMLInputElement) {
    const next = input.value.replace(/[\s-]/g, '');
    const timedOut = Date.now() >= expiration;
    if (inputBlocked || timedOut || !/^\d{0,6}$/.test(next)) {
      input.value = digits;
      if (timedOut) setNow(Date.now());
      return;
    }
    if (input.value !== next) input.value = next;
    setDigits(next);
    setCaret(input.selectionStart ?? next.length);
    if (next.length === 6 && attempted.current !== next) {
      attempted.current = next;
      onConfirm(next);
    }
  }
  return (
    <dialog
      ref={dialog}
      className={modal.dialog + ' ' + styles.codeDialog}
      aria-labelledby={title}
      aria-describedby={hint}
      onCancel={(event) => {
        event.preventDefault();
        if (!verifying) onClose();
      }}
    >
      <h2 id={title}>
        {channel === 'phone' ? 'Подтверждение телефона' : 'Подтверждение почты'}
      </h2>
      <button
        className={modal.close}
        type="button"
        aria-label="Закрыть"
        onClick={onClose}
        disabled={verifying}
      >
        ×
      </button>
      <form
        onSubmit={(event) => event.preventDefault()}
        onReset={() => {
          setDigits('');
          setCaret(0);
        }}
      >
        <p id={hint}>
          {channel === 'phone'
            ? 'Введите 6 цифр из СМС для номера'
            : 'Введите код из письма.'}{' '}
          <strong className={styles.destination}>{destination}</strong>
        </p>
        <button
          className={styles.editDestination}
          type="button"
          disabled={verifying}
          onClick={onClose}
        >
          {channel === 'phone' ? 'Изменить номер' : 'Изменить почту'}
        </button>
        {smsStatus && (
          <div className={styles.statusSlot}>
            <p
              className={styles.waitHint}
              id={hint + '-wait'}
              aria-hidden={!waitingForSms}
            >
              {phoneCodeHint}
            </p>
            {error ? (
              <p className={styles.error} role="alert" id={problem}>
                {error}
              </p>
            ) : busyMessage ? (
              <p className={styles.busyHint} role="status">
                {busyMessage}
              </p>
            ) : null}
          </div>
        )}
        {channel === 'email' && delivery === 'unknown' && (
          <p role="status">
            Сервис доставки пока не подтвердил отправку. Если сообщение уже
            пришло, код можно ввести сейчас.
          </p>
        )}
        <label>
          Код подтверждения
          <span className={styles.codeBox}>
            <input
              ref={field}
              type="text"
              dir="ltr"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              pattern="[0-9]{6}"
              required
              readOnly={inputBlocked}
              aria-invalid={verificationFailed || undefined}
              aria-describedby={[
                hint,
                waitingForSms && hint + '-wait',
                error && problem,
              ]
                .filter(Boolean)
                .join(' ')}
              className={styles.codeInput}
              onSelect={(event) =>
                setCaret(event.currentTarget.selectionStart ?? 0)
              }
              onClick={(event) => {
                const input = event.currentTarget;
                if (
                  !event.detail ||
                  input.selectionStart !== input.selectionEnd
                )
                  return;
                const bounds = input.getBoundingClientRect();
                if (!bounds.width) return;
                const slot = Math.floor(
                  (6 * (event.clientX - bounds.left)) / bounds.width,
                );
                const index = Math.min(digits.length, Math.max(0, slot));
                input.setSelectionRange(index, index);
                setCaret(index);
              }}
              onChange={(event) => change(event.currentTarget)}
            />
            <span className={styles.codeCells} aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => (
                <span
                  key={index}
                  data-current={index === Math.min(caret, 5) || undefined}
                >
                  {digits[index]}
                </span>
              ))}
            </span>
          </span>
        </label>
        {(smsStatus || (!inputBlocked && !error)) && (
          <small>После шестой цифры код проверится автоматически.</small>
        )}
        {Number.isFinite(expiration) &&
          (expired ? (
            <p role="status">Срок действия кода истёк. Запросите новый код.</p>
          ) : (
            <p>
              Код действует до{' '}
              <time dateTime={expiresAt}>
                {new Date(expiration).toLocaleTimeString('ru-RU', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
              .
            </p>
          ))}
        {!smsStatus && busyMessage && <p role="status">{busyMessage}</p>}
        {!smsStatus && error && (
          <p className={styles.error} role="alert" id={problem}>
            {error}
          </p>
        )}
        <div className={styles.resend}>
          <Button
            disabled={
              verifying ||
              sending ||
              !Number.isFinite(deadline) ||
              remaining > 0
            }
            onClick={onResend}
          >
            {uncertainResend ? 'Проверить отправку' : 'Отправить новый код'}
          </Button>
          {remaining > 0 && (
            <span role="timer" aria-label="До повторной отправки">
              Повторный запрос через {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, '0')}
            </span>
          )}
        </div>
      </form>
      <SignInHelp channel={channel} />
    </dialog>
  );
}
