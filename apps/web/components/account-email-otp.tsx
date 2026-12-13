'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/client';
import styles from './account-security.module.css';

type Challenge = {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
};
const endpoint = 'v1/auth/verification/email';
function countdown(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export default function AccountEmailOtp({
  id,
  email,
  fallback,
  confirmed,
  expired,
}: {
  id: string;
  email: string;
  fallback: ReactNode;
  confirmed: () => Promise<void>;
  expired: () => void;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const [retry, setRetry] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<string | null>(null);
  const active = useRef(false),
    lock = useRef(false);
  useEffect(() => {
    active.current = true;
    let current = true;
    api<{ otpAvailable: boolean }>(endpoint + '/capabilities')
      .then((data) => {
        if (current) setAvailable(data?.otpAvailable === true);
      })
      .catch((e: unknown) => {
        if (!current) return;
        if (e instanceof ApiError && e.status === 401) expired();
        else setAvailable(false);
      });
    return () => {
      current = false;
      active.current = false;
    };
  }, [expired]);
  const end = challenge ? Date.parse(challenge.expiresAt) : 0;
  const wait = Math.max(0, Math.ceil((retry - now) / 1000));
  const stale = !!challenge && end <= now;
  useEffect(() => {
    if (!retry && !end) return;
    let timer: number;
    function tick() {
      const t = Date.now();
      setNow(t);
      if (t < retry || t < end) timer = window.setTimeout(tick, 1000);
    }
    timer = window.setTimeout(tick, 500);
    return () => window.clearTimeout(timer);
  }, [retry, end]);
  useEffect(() => {
    if (challenge && !busy) input.current?.focus();
  }, [challenge, busy]);
  async function submit(confirm: boolean) {
    if (
      lock.current ||
      (confirm
        ? !challenge || Date.now() >= end || code.length !== 6
        : Date.now() < retry)
    )
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (confirm && challenge) {
        const answer = await api<{ verified: boolean }>(
          endpoint + '/otp/confirm',
          'POST',
          { challengeId: challenge.challengeId, code },
        );
        if (!active.current) return;
        if (!answer?.verified) throw new Error();
        await confirmed();
      } else {
        pending.current ??= crypto.randomUUID();
        const data = await api<Challenge>(
          endpoint + '/otp',
          'POST',
          { expectedUserId: id },
          { idempotencyKey: pending.current },
        );
        if (!active.current) return;
        if (
          !data?.challengeId ||
          !(Date.parse(data.expiresAt) > Date.now()) ||
          !Number.isFinite(Date.parse(data.resendAfter))
        )
          throw new Error();
        pending.current = null;
        setChallenge(data);
        setCode('');
        setNow(Date.now());
        setRetry(Date.parse(data.resendAfter));
      }
    } catch (e) {
      if (!active.current) return;
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 401) {
        expired();
        return;
      }
      if (status >= 400 && status < 500) pending.current = null;
      if (status === 429) {
        const delay = (e instanceof ApiError && e.retryAfterSeconds) || 60;
        setNow(Date.now());
        setRetry(Date.now() + delay * 1000);
      }
      if (confirm) setCode('');
      setError(
        status === 429
          ? 'Слишком много попыток. Подождите перед повторной отправкой.'
          : status === 409
            ? 'Данные изменились. Обновите профиль.'
            : confirm && [400, 422].includes(status)
              ? 'Неверный код или истёк срок его действия. Проверьте код в последнем письме.'
              : 'Не удалось выполнить запрос. Повторите попытку.',
      );
    } finally {
      if (active.current) {
        setBusy(false);
        lock.current = false;
      }
    }
  }
  if (available === null)
    return <p role="status">Проверяем способ подтверждения…</p>;
  if (!available)
    return (
      <>
        <p>
          Отправим ссылку для подтверждения на <strong>{email}</strong>.
        </p>
        {fallback}
      </>
    );
  return (
    <div className={styles.emailOtp}>
      <p>
        {challenge ? 'Введите шесть цифр из письма на ' : 'Отправим код на '}
        <strong>{email}</strong>.
      </p>
      {challenge && !stale && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(true);
          }}
        >
          <label>
            Код из письма
            <input
              ref={input}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              disabled={busy}
              value={code}
              aria-invalid={!!error}
              aria-describedby={error ? 'email-code-error' : undefined}
              onPaste={(e) => {
                const digits = e.clipboardData
                  .getData('text')
                  .trim()
                  .replace(/[\s-]/g, '');
                e.preventDefault();
                if (/^\d{6}$/.test(digits)) {
                  setCode(digits);
                  setError('');
                }
              }}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                setError('');
              }}
            />
          </label>
          <button
            className={styles.primary}
            type="submit"
            disabled={busy || code.length !== 6}
          >
            Подтвердить почту
          </button>
        </form>
      )}
      {stale && <p role="status">Код больше не действует. Запросите новый.</p>}
      {error && (
        <p id="email-code-error" role="alert">
          {error}
        </p>
      )}
      {wait > 0 ? (
        <p role="timer">Отправить код повторно через {countdown(wait)}</p>
      ) : (
        <button
          className={challenge ? styles.secondary : styles.primary}
          type="button"
          disabled={busy}
          onClick={() => void submit(false)}
        >
          {challenge ? 'Отправить код повторно' : 'Отправить код'}
        </button>
      )}
      <button
        type="button"
        disabled={busy}
        className={styles.textButton}
        onClick={() => setAvailable(false)}
      >
        Получить ссылку вместо кода
      </button>
    </div>
  );
}
