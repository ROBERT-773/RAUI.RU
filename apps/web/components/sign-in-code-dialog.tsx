'use client';

import { Button } from '@raui/ui';
import {
  Clock3,
  Info,
  LoaderCircle,
  RotateCw,
  TriangleAlert,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import BrandLogo from './brand-logo';
import SignInHelp from './sign-in-help';
import styles from './phone-sign-in.module.css';
import auth from './auth-dialog.module.css';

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
  const editDestination = useRef<HTMLButtonElement>(null);
  const attempted = useRef('');
  const [digits, setDigits] = useState('');
  const [caret, setCaret] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const reduceMotion = useReducedMotion();
  const title = useId();
  const hint = useId();
  const problem = useId();
  const deadline = Date.parse(resendAfter);
  const expiration = Date.parse(expiresAt);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = now >= expiration;
  const unavailable = delivery === 'unavailable';
  const inputBlocked =
    verifying || sending || uncertainResend || expired || unavailable;
  const invalid = verificationFailed && !verifying;
  const smsStatus =
    channel === 'phone' && !expired && !uncertainResend && !unavailable;
  const waitingForSms = smsStatus && !error && !verifying && !sending;
  const busyMessage = verifying
    ? 'Проверяем код…'
    : sending
      ? 'Запрашиваем код…'
      : '';
  const errorAlert = error && (
    <p className={styles.error} role="alert" id={problem}>
      <TriangleAlert size={16} strokeWidth={1.8} aria-hidden="true" />
      {error}
    </p>
  );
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
    if (unavailable) editDestination.current?.focus();
  }, [unavailable]);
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
  function slotAt(input: HTMLInputElement, point: number) {
    const bounds = input.getBoundingClientRect();
    return bounds.width
      ? Math.min(
          5,
          Math.max(0, Math.floor(((point - bounds.left) / bounds.width) * 6)),
        )
      : 0;
  }
  return (
    <dialog
      ref={dialog}
      className={`${styles.codeDialog} ${auth.tones}`}
      aria-labelledby={title}
      aria-describedby={hint}
      onCancel={(event) => {
        event.preventDefault();
        if (!verifying) onClose();
      }}
    >
      <div className={styles.header}>
        <BrandLogo showCaption={false} />
        <h2 id={title}>
          {channel === 'phone'
            ? 'Подтверждение телефона'
            : 'Подтверждение почты'}
        </h2>
      </div>
      <button
        className={styles.close}
        type="button"
        aria-label="Закрыть"
        onClick={onClose}
        disabled={verifying}
      >
        <X size={21} strokeWidth={1.55} aria-hidden="true" />
      </button>
      <form
        onSubmit={(event) => event.preventDefault()}
        onReset={() => {
          setDigits('');
          setCaret(0);
        }}
      >
        <div className={styles.contact}>
          <p id={hint}>
            {channel === 'phone'
              ? 'Введите 6 цифр из СМС для номера'
              : 'Введите код из письма на адрес'}{' '}
            <strong className={styles.destination}>{destination}</strong>
          </p>
          <button
            ref={editDestination}
            className={styles.editDestination}
            type="button"
            disabled={verifying}
            onClick={onClose}
          >
            {channel === 'phone' ? 'Изменить номер' : 'Изменить почту'}
          </button>
        </div>
        {smsStatus && (
          <div className={styles.statusSlot}>
            <p
              className={styles.waitHint}
              id={hint + '-wait'}
              aria-hidden={!waitingForSms}
              hidden={Boolean(error)}
            >
              <Info size={18} aria-hidden="true" />
              <span>
                СМС может прийти с небольшой задержкой. Пока ждёте, оставьте эту
                страницу открытой.
              </span>
            </p>
            {error ? (
              errorAlert
            ) : busyMessage ? (
              <p className={styles.busyHint} role="status">
                <LoaderCircle
                  className={auth.progressIcon}
                  size={18}
                  aria-hidden="true"
                />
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
        {!unavailable && (
          <label className={styles.codeLabel}>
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
                aria-invalid={invalid || undefined}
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
                onPointerMove={(event) => {
                  if (event.pointerType === 'mouse')
                    setHovered(slotAt(event.currentTarget, event.clientX));
                }}
                onPointerLeave={() => setHovered(null)}
                onClick={(event) => {
                  const input = event.currentTarget;
                  if (
                    !event.detail ||
                    input.selectionStart !== input.selectionEnd
                  )
                    return;
                  const index = Math.min(
                    digits.length,
                    slotAt(input, event.clientX),
                  );
                  input.setSelectionRange(index, index);
                  setCaret(index);
                }}
                onChange={(event) => change(event.currentTarget)}
              />
              <span
                className={styles.codeCells}
                aria-hidden="true"
                data-error={invalid || undefined}
              >
                {Array.from({ length: 6 }, (_, index) => (
                  <span
                    key={index}
                    data-current={index === Math.min(caret, 5) || undefined}
                    data-hovered={index === hovered || undefined}
                    data-filled={Boolean(digits[index]) || undefined}
                  >
                    {digits[index] && (
                      <motion.span
                        key={digits[index]}
                        className={styles.digit}
                        initial={
                          reduceMotion ? false : { opacity: 0.55, scale: 0.74 }
                        }
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{
                          type: 'spring',
                          stiffness: 460,
                          damping: 27,
                        }}
                      >
                        {digits[index]}
                      </motion.span>
                    )}
                  </span>
                ))}
              </span>
            </span>
          </label>
        )}
        {(smsStatus || (!inputBlocked && !error)) && (
          <small className={styles.autoCheck}>
            После шестой цифры код проверится автоматически.
          </small>
        )}
        {!unavailable &&
          Number.isFinite(expiration) &&
          (expired ? (
            <p role="status">Срок действия кода истёк. Запросите новый код.</p>
          ) : (
            <p className={styles.expiry}>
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
        {!smsStatus && errorAlert}
        <div className={styles.resend}>
          {remaining > 0 && (
            <span
              className={styles.timer}
              role="timer"
              aria-label="До повторной отправки"
            >
              <Clock3 size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>
                Повторный запрос через{' '}
                <strong>
                  {Math.floor(remaining / 60)}:
                  {String(remaining % 60).padStart(2, '0')}
                </strong>
              </span>
            </span>
          )}
          <Button
            type="button"
            disabled={
              verifying ||
              sending ||
              !Number.isFinite(deadline) ||
              remaining > 0
            }
            onClick={onResend}
          >
            <RotateCw size={17} strokeWidth={1.8} aria-hidden="true" />
            {uncertainResend ? 'Проверить отправку' : 'Отправить новый код'}
          </Button>
        </div>
      </form>
      <SignInHelp channel={channel} />
    </dialog>
  );
}
