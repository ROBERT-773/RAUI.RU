'use client';
import { Button } from '@raui/ui';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import authStyles from './auth-dialog.module.css';
import { phoneCodeHint } from '../lib/phone-code-hint';
import { ApiError, api } from '../lib/client';
import {
  pollSmsDelivery,
  smsDeliveryFailure,
  type SmsDeliveryReceipt,
} from '../lib/sms-delivery';
import {
  editPhoneInput,
  invalidSmsPhoneInput,
  normalizeSmsPhoneInput,
} from '../lib/phone-input';
interface Challenge extends SmsDeliveryReceipt {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
  deliveryStatus?: boolean;
}
function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
const deliveryCopy = {
  unknown: phoneCodeHint,
  unavailable: 'SMS сейчас недоступно. Повторите запрос позже.',
};
export default function PhoneOtpForm({
  onConfirmed,
  onSessionExpired,
  onBusy,
  compact = false,
  initialPhone = '+7',
  disabled = false,
}: {
  onConfirmed: () => void | Promise<void>;
  onSessionExpired?: () => void;
  onBusy?: (busy: boolean) => void;
  compact?: boolean;
  initialPhone?: string;
  disabled?: boolean;
}) {
  const [phone, setPhone] = useState(initialPhone);
  const [reviewPhone, setReviewPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [operation, setOperation] = useState<'request' | 'confirm' | null>(
    null,
  );
  const busy = operation !== null;
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const epoch = useRef(0);
  const lock = useRef(false);
  const phoneField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const pending = useRef<{ phone: string; key: string } | null>(null);
  const callbacks = useRef({ onConfirmed, onSessionExpired, onBusy });
  useEffect(() => {
    callbacks.current = { onConfirmed, onSessionExpired, onBusy };
  }, [onConfirmed, onSessionExpired, onBusy]);
  useEffect(() => {
    const generation = epoch;
    const request = pending;
    const activeLock = lock;
    const listeners = callbacks;
    ++generation.current;
    return () => {
      ++generation.current;
      request.current = null;
      if (activeLock.current) listeners.current.onBusy?.(false);
    };
  }, []);
  useEffect(() => {
    if (!challenge && !resendAt) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (challenge && time >= Date.parse(challenge.expiresAt)) setCode('');
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [challenge, resendAt]);
  useEffect(() => {
    if (
      challenge &&
      challenge.delivery !== 'unavailable' &&
      !busy &&
      document.visibilityState !== 'hidden'
    )
      codeField.current?.focus();
  }, [challenge, busy]);
  useEffect(() => {
    if (challenge?.deliveryStatus !== true || challenge.delivery !== 'unknown')
      return;
    const { challengeId } = challenge;
    return pollSmsDelivery(
      () =>
        api<SmsDeliveryReceipt>(
          `v1/auth/verification/phone/otp/${challengeId}/delivery`,
        ),
      (receipt) => {
        setChallenge((previous) =>
          previous?.challengeId === challengeId
            ? { ...previous, ...receipt }
            : previous,
        );
        setNotice(
          receipt.delivery === 'accepted'
            ? 'Код отправлен на ' + phone + '.'
            : smsDeliveryFailure(
                receipt.deliveryError,
                deliveryCopy.unavailable,
              ),
        );
        if (receipt.delivery === 'unavailable') setCode('');
      },
    );
  }, [challenge, phone]);
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expired = Boolean(challenge && now >= Date.parse(challenge.expiresAt));
  function failure(value: unknown) {
    if (
      value instanceof ApiError &&
      value.limitReason === 'verification' &&
      value.retryAfterSeconds
    ) {
      const current = Date.now();
      setNow(current);
      setResendAt(current + value.retryAfterSeconds * 1000);
      setChallenge(null);
      pending.current = null;
    }
    setError(
      value instanceof Error
        ? value.message
        : 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    );
    if (value instanceof Error && 'status' in value && value.status === 401)
      callbacks.current.onSessionExpired?.();
  }
  async function request() {
    if (lock.current || disabled || Date.now() < resendAt) return;
    const normalized = normalizeSmsPhoneInput(pending.current?.phone ?? phone);
    if (!normalized) {
      setError(invalidSmsPhoneInput);
      return;
    }
    if (
      !pending.current &&
      !normalized.startsWith('+7') &&
      reviewPhone !== normalized
    ) {
      setReviewPhone(normalized);
      setError('');
      return;
    }
    setReviewPhone('');
    lock.current = true;
    setOperation('request');
    callbacks.current.onBusy?.(true);
    setError('');
    setNotice('');
    setCode('');
    setChallenge(null);
    const current = epoch.current;
    const allocation = pending.current ?? {
      phone: normalized,
      key: crypto.randomUUID(),
    };
    setPhone(allocation.phone);
    pending.current = allocation;
    try {
      const result = await api<Challenge>(
        'v1/auth/verification/phone/otp',
        'POST',
        { phone: allocation.phone },
        { idempotencyKey: allocation.key },
      );
      if (current !== epoch.current) return;
      // Do not retain an unusable challenge or interpret malformed JSON as delivery.
      if (
        !result ||
        typeof result.challengeId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          result.challengeId,
        ) ||
        !['accepted', 'unavailable', 'unknown'].includes(result.delivery) ||
        !Number.isFinite(Date.parse(result.expiresAt)) ||
        !Number.isFinite(Date.parse(result.resendAfter))
      )
        throw new Error(
          'Не удалось подтвердить результат запроса. Попробуйте ещё раз.',
        );
      setChallenge(result);
      setNow(Date.now());
      setResendAt(Date.parse(result.resendAfter));
      setNotice(
        result.delivery === 'accepted'
          ? 'Код отправлен на ' + allocation.phone + '.'
          : result.delivery === 'unavailable'
            ? smsDeliveryFailure(result.deliveryError, deliveryCopy.unavailable)
            : deliveryCopy.unknown,
      );
      setUncertain(false);
      pending.current = null;
    } catch (value) {
      if (current !== epoch.current) return;
      const status =
        value instanceof Error && 'status' in value ? value.status : undefined;
      if (typeof status === 'number' && status >= 400 && status < 500) {
        pending.current = null;
        setUncertain(false);
        if (status === 429) {
          const seconds =
            'retryAfterSeconds' in (value as Error)
              ? (value as Error & { retryAfterSeconds?: number })
                  .retryAfterSeconds
              : undefined;
          setNow(Date.now());
          setResendAt(
            Date.now() +
              (typeof seconds === 'number' && seconds > 0 ? seconds : 60) *
                1000,
          );
        }
      } else setUncertain(true);
      failure(value);
    } finally {
      if (current === epoch.current) {
        lock.current = false;
        setOperation(null);
        callbacks.current.onBusy?.(false);
      }
    }
  }
  async function confirm() {
    if (
      lock.current ||
      disabled ||
      !challenge ||
      Date.now() >= Date.parse(challenge.expiresAt) ||
      !/^[0-9]{6}$/.test(code)
    )
      return;
    lock.current = true;
    setOperation('confirm');
    callbacks.current.onBusy?.(true);
    setError('');
    setNotice('');
    const submitted = code;
    setCode('');
    const current = epoch.current;
    try {
      const result = await api<{ verified?: boolean }>(
        'v1/auth/verification/phone/otp/confirm',
        'POST',
        {
          challengeId: challenge.challengeId,
          code: submitted,
        },
      );
      if (current !== epoch.current) return;
      if (result?.verified !== true)
        throw new Error(
          'Не удалось проверить результат подтверждения. Обновите профиль.',
        );
      setChallenge(null);
      await callbacks.current.onConfirmed();
    } catch (value) {
      if (current === epoch.current) failure(value);
    } finally {
      if (current === epoch.current) {
        lock.current = false;
        setOperation(null);
        callbacks.current.onBusy?.(false);
      }
    }
  }
  const enteringCode =
    compact && challenge && challenge.delivery !== 'unavailable';
  return (
    <section
      data-entering-code={enteringCode || undefined}
      aria-label="Подтверждение телефона SMS-кодом"
    >
      <form
        className="contact-action-row"
        onSubmit={(event) => {
          event.preventDefault();
          void request();
        }}
      >
        <label>
          Номер телефона для SMS
          <input
            ref={phoneField}
            type="tel"
            autoComplete="tel"
            value={phone}
            required
            readOnly={Boolean(challenge)}
            disabled={busy || disabled || uncertain}
            onPaste={(event) => {
              if (challenge) return;
              const pasted = normalizeSmsPhoneInput(
                event.clipboardData.getData('text'),
              );
              if (!pasted) return;
              event.preventDefault();
              setPhone(pasted);
              setReviewPhone('');
              setCode('');
              setChallenge(null);
              setNotice('');
            }}
            onChange={(event) => {
              setPhone(
                editPhoneInput(event.target.value, phone === '+7') || '+7',
              );
              setReviewPhone('');
              setCode('');
              setChallenge(null);
              setNotice('');
            }}
          />
        </label>
        {challenge && (
          <Button
            type="button"
            disabled={busy || disabled}
            onClick={() => {
              setChallenge(null);
              setCode('');
              setError('');
              setNotice('');
              phoneField.current?.focus();
              phoneField.current?.select();
            }}
          >
            {compact ? 'Изменить номер' : 'Исправить номер'}
          </Button>
        )}
        <Button
          className={
            operation === 'request' ? authStyles.withProgress : undefined
          }
          type="submit"
          aria-busy={operation === 'request'}
          hidden={!!enteringCode && remaining > 0}
          disabled={busy || disabled || remaining > 0}
        >
          {operation === 'request' && (
            <LoaderCircle
              className={authStyles.progressIcon}
              size={16}
              aria-hidden="true"
            />
          )}
          {uncertain
            ? 'Проверить результат запроса'
            : reviewPhone
              ? 'Отправить на ' + reviewPhone
              : challenge
                ? 'Отправить код повторно'
                : 'Отправить код'}
        </Button>
      </form>
      {reviewPhone && (
        <p role="status">
          Проверьте код страны перед отправкой на {reviewPhone}. Для российского
          номера введите +7 и десять цифр.
        </p>
      )}
      {enteringCode && challenge.delivery === 'accepted' ? (
        <p role="status">
          Введите код из SMS на <strong>{phone}</strong>.
        </p>
      ) : (
        notice && <p role="status">{notice}</p>
      )}
      {remaining > 0 && (
        <p role="timer">
          {challenge &&
          challenge.delivery !== 'unavailable' &&
          Date.parse(challenge.expiresAt) === resendAt
            ? 'Код действует ещё ' +
              clock(remaining) +
              '. Затем можно запросить новый.'
            : (compact
                ? 'Отправить код повторно через '
                : 'Повторная отправка через ') +
              clock(remaining) +
              '.'}
        </p>
      )}
      {challenge && challenge.delivery !== 'unavailable' && (
        <form
          className="contact-action-row"
          onSubmit={(event) => {
            event.preventDefault();
            void confirm();
          }}
        >
          <label>
            SMS-код из 6 цифр
            <input
              ref={codeField}
              aria-invalid={Boolean(error)}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              value={code}
              disabled={busy || disabled || expired}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                setError('');
              }}
              onPaste={(event) => {
                const text = event.clipboardData.getData('text');
                const candidates = text
                  .match(/[0-9]+/g)
                  ?.filter((part) => part.length === 6);
                const grouped = text
                  .trim()
                  .match(/^([0-9]{3})[\s-]+([0-9]{3})$/);
                event.preventDefault();
                if (grouped || candidates?.length === 1) {
                  setCode(
                    grouped ? grouped[1]! + grouped[2]! : candidates![0]!,
                  );
                  setError('');
                } else {
                  setError('Вставьте один шестизначный код из СМС.');
                }
              }}
            />
          </label>
          <Button
            className={
              operation === 'confirm' ? authStyles.withProgress : undefined
            }
            type="submit"
            aria-busy={operation === 'confirm'}
            disabled={busy || disabled || expired || !/^[0-9]{6}$/.test(code)}
          >
            {operation === 'confirm' && (
              <LoaderCircle
                className={authStyles.progressIcon}
                size={16}
                aria-hidden="true"
              />
            )}
            Подтвердить телефон
          </Button>
          {!compact &&
            !expired &&
            Date.parse(challenge.expiresAt) !== resendAt && (
              <p role="timer">
                Код действует ещё{' '}
                {clock(
                  Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000),
                )}
                .
              </p>
            )}
          {expired && (
            <p role="status">Срок действия кода истёк. Запросите новый код.</p>
          )}
        </form>
      )}
      {!challenge && remaining > 0 && (
        <p>
          После окончания паузы нажмите «Отправить код». Поле для ввода появится
          здесь.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
