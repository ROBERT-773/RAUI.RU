'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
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

type LoginResult =
  | { ticket: string }
  | { csrfToken: string; user: { documentsAccepted: boolean } };
export default function StaffSignIn() {
  const [visible, setVisible] = useState(false);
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
    setVisible(false);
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
      } else {
        const response =
          step.method === 'totp'
            ? await api<LoginResult>(endpoint + 'confirm', 'POST', {
                ticket: step.ticket,
                code,
              })
            : step.method === 'sms'
              ? await api<LoginResult>(endpoint + 'sms/confirm', 'POST', {
                  phone: step.phone,
                  browserKey: step.browserKey,
                  challengeId: step.challengeId,
                  code,
                })
              : await api<LoginResult>(endpoint + 'password', 'POST', {
                  email: String(values.get('email')).trim(),
                  password: values.get('password'),
                });
        if ('ticket' in response) {
          changeStep({ method: 'totp', ticket: response.ticket });
        } else {
          setCsrf(response.csrfToken);
          window.dispatchEvent(
            new CustomEvent('raui-session-changed', {
              detail: { documentsAccepted: response.user.documentsAccepted },
            }),
          );
          form.reset();
          window.location.replace(
            response.user.documentsAccepted ? '/admin' : '/account',
          );
          return;
        }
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
              : 'Проверьте данные для входа и повторите попытку.',
      );
    } finally {
      setBusy(false);
    }
  }

  const primary = step.method === 'password' || step.method === 'phone';
  const Reveal = visible ? EyeOff : Eye;
  return (
    <main id="content" className={styles.stage}>
      <section className={styles.entry} aria-labelledby="staff-login-heading">
        <span aria-hidden="true" className={styles.emblem}>
          <ShieldCheck size={27} strokeWidth={1.8} />
        </span>
        <h1 id="staff-login-heading">
          {primary ? 'Вход для сотрудников' : 'Подтверждение входа'}
        </h1>
        {primary ? (
          <div
            className={styles.methods}
            role="group"
            aria-label="Способ входа"
          >
            <button
              type="button"
              disabled={busy}
              aria-pressed={step.method === 'password'}
              onClick={() => changeStep({ method: 'password' })}
            >
              <Mail size={17} />
              По почте
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={step.method === 'phone'}
              onClick={() => changeStep({ method: 'phone' })}
            >
              <MessageSquare size={17} />
              По SMS
            </button>
          </div>
        ) : (
          <p className={styles.hint}>
            {step.method === 'sms'
              ? 'Введите код из SMS для номера ' + step.phone
              : 'Введите одноразовый код из приложения.'}
          </p>
        )}
        <form key={step.method} onSubmit={submit} aria-busy={busy}>
          {step.method === 'password' ? (
            <>
              <div className={styles.field}>
                <label htmlFor="staff-email">Электронная почта</label>
                <input
                  id="staff-email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  placeholder="name@company.ru"
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="staff-password">Пароль</label>
                <div className={styles.secret}>
                  <input
                    id="staff-password"
                    type={visible ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Введите пароль"
                    maxLength={128}
                    required
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                    onClick={() => setVisible(!visible)}
                  >
                    <Reveal size={19} />
                  </button>
                </div>
              </div>
            </>
          ) : step.method === 'phone' ? (
            <div className={styles.field}>
              <label htmlFor="staff-phone">Номер телефона</label>
              <input
                id="staff-phone"
                type="tel"
                name="phone"
                autoComplete="tel"
                minLength={8}
                placeholder="+7 (000) 000-00-00"
                required
              />
            </div>
          ) : (
            <div className={styles.field}>
              <label htmlFor="staff-code">
                {step.method === 'sms' ? 'Код из SMS' : 'Код из приложения'}
              </label>
              <input
                id="staff-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </div>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <button type="submit" className={styles.submit} disabled={busy}>
            {busy
              ? 'Подождите…'
              : step.method === 'phone'
                ? 'Получить код'
                : 'Войти'}
            <ArrowRight size={19} aria-hidden="true" />
          </button>
          {!primary && (
            <button
              type="button"
              className={styles.reset}
              disabled={busy}
              onClick={() =>
                changeStep({
                  method: step.method === 'sms' ? 'phone' : 'password',
                })
              }
            >
              Назад
            </button>
          )}
        </form>
      </section>
      <span className={styles.caption}>
        <KeyRound size={15} aria-hidden="true" /> Доступ только для сотрудников
        РАУИ
      </span>
    </main>
  );
}
