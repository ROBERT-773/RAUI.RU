'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError, setCsrf } from '../lib/client';
import {
  signInBrowserKey,
  type SmsChallenge,
} from '../lib/pending-sign-in-sms';
import { invalidPhoneInput, normalizePhoneInput } from '../lib/phone-input';
import styles from './staff-sign-in.module.css';

type Step =
  | { method: 'password' | 'phone' }
  | { method: 'sms'; phone: string; browserKey: string; challengeId: string }
  | { method: 'totp'; ticket: string };

export default function StaffSignIn({
  onVerified,
  onCheckEnrollment,
}: {
  onVerified: () => void;
  onCheckEnrollment: () => Promise<boolean>;
}) {
  const [step, setStep] = useState<Step>({ method: 'password' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const smsRequest = useRef<{
    phone: string;
    browserKey: string;
    key: string;
  } | null>(null);
  const endpoint = 'v1/auth/staff-sign-in/';

  function changeStep(next: Step) {
    setStep(next);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const code = String(values.get('code') ?? '');
    setError('');
    setBusy(true);
    try {
      if (step.method === 'phone') {
        const phone = normalizePhoneInput(String(values.get('phone')));
        if (!phone) {
          setError(invalidPhoneInput);
          return;
        }
        if (smsRequest.current?.phone !== phone)
          smsRequest.current = {
            phone,
            browserKey: signInBrowserKey(),
            key: crypto.randomUUID(),
          };
        const { browserKey, key } = smsRequest.current;
        const { challengeId } = await api<SmsChallenge>(
          endpoint + 'sms',
          'POST',
          { phone, browserKey },
          { idempotencyKey: key },
        );
        smsRequest.current = null;
        changeStep({ method: 'sms', phone, browserKey, challengeId });
      } else if (step.method === 'totp') {
        const session = await api<{
          csrfToken: string;
          user: { documentsAccepted: boolean };
        }>(endpoint + 'confirm', 'POST', { ticket: step.ticket, code });
        setCsrf(session.csrfToken);
        window.dispatchEvent(
          new CustomEvent('raui-session-changed', {
            detail: { documentsAccepted: session.user.documentsAccepted },
          }),
        );
        onVerified();
      } else {
        const response =
          step.method === 'sms'
            ? await api<{ ticket: string }>(endpoint + 'sms/confirm', 'POST', {
                phone: step.phone,
                browserKey: step.browserKey,
                challengeId: step.challengeId,
                code,
              })
            : await api<{ ticket: string }>(endpoint + 'password', 'POST', {
                email: String(values.get('email')).trim(),
                password: values.get('password'),
              });
        changeStep({ method: 'totp', ticket: response.ticket });
      }
      form.reset();
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 429
          ? 'Слишком много попыток. Попробуйте позже.'
          : failure instanceof ApiError && failure.status === 503
            ? 'Служба входа временно недоступна. Попробуйте позже.'
            : step.method === 'totp' || step.method === 'sms'
              ? 'Проверьте код. Если срок действия истёк, начните вход заново.'
              : 'Не удалось продолжить вход. Проверьте данные служебной учётной записи.',
      );
    } finally {
      setBusy(false);
    }
  }

  const primary = step.method === 'password' || step.method === 'phone';
  return (
    <section className={styles.entry} aria-labelledby="staff-login-heading">
      <h1 id="staff-login-heading">Служебный вход</h1>
      <p>
        {primary
          ? 'После первого шага понадобится код из приложения-аутентификатора.'
          : step.method === 'sms'
            ? 'Введите код из SMS для подтверждённого номера.'
            : 'Введите текущий код из подключённого приложения-аутентификатора.'}
      </p>
      <form key={step.method} onSubmit={submit}>
        {step.method === 'password' ? (
          <>
            <label>
              Электронная почта
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Пароль
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </label>
          </>
        ) : step.method === 'phone' ? (
          <label>
            Подтверждённый телефон
            <input
              type="tel"
              name="phone"
              autoComplete="tel"
              placeholder="+7"
              required
            />
          </label>
        ) : (
          <label>
            {step.method === 'sms' ? 'Код из SMS' : 'Код из приложения'}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>
          {step.method === 'phone'
            ? 'Получить SMS'
            : step.method === 'totp'
              ? 'Войти'
              : 'Продолжить'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            changeStep({
              method: step.method === 'password' ? 'phone' : 'password',
            })
          }
        >
          {primary
            ? step.method === 'password'
              ? 'Войти по SMS'
              : 'Войти по паролю'
            : 'Начать вход заново'}
        </button>
      </form>
      {primary && (
        <details className={styles.setup}>
          <summary>Первое подключение приложения</summary>
          <ol>
            <li>
              <Link href="/account" target="_blank" rel="noopener noreferrer">
                Откройте вход в аккаунт в новой вкладке
              </Link>{' '}
              и войдите по паролю в учётную запись, которой администратор
              назначил служебные права.
            </li>
            <li>
              Вернитесь сюда и нажмите «Проверить доступ». Для подключения
              приложения понадобится пароль аккаунта.
            </li>
          </ol>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                if (!(await onCheckEnrollment()))
                  setError(
                    'Приложение уже подключено. Выберите способ входа выше.',
                  );
              } catch (failure) {
                setError(
                  failure instanceof ApiError &&
                    [401, 403].includes(failure.status)
                    ? 'Войдите по паролю в учётную запись сотрудника и повторите проверку.'
                    : 'Не удалось проверить доступ. Попробуйте ещё раз.',
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            Проверить доступ
          </button>
        </details>
      )}
    </section>
  );
}
