'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageSquare,
} from 'lucide-react';
import { api, ApiError, setCsrf } from '../lib/client';
import {
  signInBrowserKey,
  type SmsChallenge,
} from '../lib/pending-sign-in-sms';
import {
  invalidSmsPhoneInput,
  normalizeSmsPhoneInput,
} from '../lib/phone-input';
import styles from './staff-sign-in.module.css';

type Step =
  | { method: 'password' }
  | { method: 'phone'; expiredFor?: string }
  | {
      method: 'sms';
      phone: string;
      browserKey: string;
      challengeId: string;
      expiresAt: number;
      resendAfter: number;
    }
  | { method: 'totp'; ticket: string };

type Pause = {
  method: Step['method'];
  until: number;
  phone?: string;
  message: string;
};

function editStaffPhone(value: string) {
  if (value.startsWith('+')) return value;
  // Keep the second eight in 8 800. A pasted ten-digit number can itself start with 8.
  if (/^8[\d ()-]*$/.test(value))
    return normalizeSmsPhoneInput(value) ?? '+7' + value.slice(1);
  if (/^9\d*$/.test(value)) return '+7' + value;
  if (/^7\d{10}$/.test(value)) return '+' + value;
  return value;
}

function retryTime(until: number) {
  const date = new Date(until);
  const clock = 'в ' + date.toLocaleTimeString('ru-RU');
  return date.toDateString() === new Date().toDateString()
    ? clock
    : date.toLocaleDateString('ru-RU') + ' ' + clock;
}

const limitMessages = {
  verification: 'Слишком много попыток ввода кода.',
  hourly: 'Достигнут часовой лимит SMS.',
  daily: 'Достигнут суточный лимит SMS.',
  cooldown: 'Вы недавно запрашивали код.',
};

type LoginResult =
  | { ticket: string }
  | { csrfToken: string; user: { documentsAccepted: boolean } };
export default function StaffSignIn() {
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState<Step>({ method: 'password' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [pause, setPause] = useState<Pause>();
  const waiting =
    pause?.method === step.method &&
    (!pause.phone || pause.phone === normalizeSmsPhoneInput(phoneInput));
  useEffect(() => {
    if (!pause) return;
    const timer = setTimeout(
      () => setPause(undefined),
      Math.max(0, pause.until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pause]);
  useEffect(() => {
    if (busy || step.method !== 'sms') return;
    const timer = setTimeout(
      () => {
        setStep({ method: 'phone', expiredFor: step.phone });
        setError('Срок действия кода истёк. Запросите новый код.');
      },
      Math.max(0, step.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [busy, step]);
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
    if (busy || waiting) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const phone =
      step.method === 'phone'
        ? normalizeSmsPhoneInput(String(values.get('phone')))
        : step.method === 'sms'
          ? step.phone
          : null;
    const code = String(values.get('code') ?? '');
    setError('');
    setBusy(true);
    try {
      if (step.method === 'phone') {
        if (!phone) {
          setError(invalidSmsPhoneInput);
          return;
        }
        setPhoneInput(phone);
        if (smsRequest.current?.phone !== phone)
          smsRequest.current = {
            phone,
            browserKey: signInBrowserKey(),
            key: crypto.randomUUID(),
          };
        const { browserKey, key } = smsRequest.current;
        const challenge = await api<SmsChallenge>(
          endpoint + 'sms',
          'POST',
          { phone, browserKey },
          { idempotencyKey: key },
        );
        smsRequest.current = null;
        changeStep({
          method: 'sms',
          phone,
          browserKey,
          challengeId: challenge.challengeId,
          expiresAt: Date.parse(challenge.expiresAt),
          resendAfter: Date.parse(challenge.resendAfter),
        });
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
      if (failure instanceof ApiError && failure.status === 429) {
        const until = Date.now() + (failure.retryAfterSeconds ?? 0) * 1000;
        const locked = failure.limitReason === 'verification';
        const needNewCode =
          step.method === 'sms' && (locked || until >= step.expiresAt);
        const method = needNewCode ? 'phone' : step.method;
        if (needNewCode) changeStep({ method: 'phone' });
        const message = failure.limitReason
          ? limitMessages[failure.limitReason]
          : 'Слишком много запросов.';
        if (failure.retryAfterSeconds) {
          setPause({
            method,
            until,
            message,
            ...(method === 'phone' && phone ? { phone } : {}),
          });
        } else {
          setError(locked ? failure.message : message + ' Попробуйте позже.');
        }
        return;
      }
      setError(
        failure instanceof ApiError && failure.status === 503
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
        <img
          className={styles.emblem}
          src="/raui-logo-sapphire-icon.svg"
          width={56}
          height={56}
          alt=""
        />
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
        <form
          key={step.method}
          onSubmit={submit}
          aria-busy={busy}
          onChange={() => setError('')}
        >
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
                pattern={String.raw`(?:\+?[78][\s\(\)\-]*)?(?:[0-9][\s\(\)\-]*){10}`}
                onInvalid={(event) => {
                  event.preventDefault();
                  event.currentTarget.focus();
                  setError(invalidSmsPhoneInput);
                }}
                value={phoneInput}
                readOnly={busy}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setPhoneInput(
                    value === '+' && phoneInput === '+7'
                      ? ''
                      : editStaffPhone(value),
                  );
                }}
                onPaste={(event) => {
                  const field = event.currentTarget;
                  if (
                    field.readOnly ||
                    field.selectionEnd !== field.value.length ||
                    !(
                      field.selectionStart === 0 ||
                      (field.selectionStart === 2 &&
                        field.value.startsWith('+7'))
                    )
                  )
                    return;
                  const pasted = normalizeSmsPhoneInput(
                    event.clipboardData.getData('text'),
                  );
                  if (!pasted) return;
                  event.preventDefault();
                  setPhoneInput(pasted);
                  setError('');
                }}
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
          {waiting ? (
            <p className={styles.error} role="alert">
              {pause.message}{' '}
              {step.method === 'phone'
                ? 'Новый код можно запросить'
                : 'Повторите попытку'}{' '}
              {retryTime(pause.until)}.
            </p>
          ) : (
            error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )
          )}
          <button
            type="submit"
            className={styles.submit}
            disabled={busy || waiting}
          >
            {busy
              ? 'Подождите…'
              : step.method === 'phone'
                ? step.expiredFor === normalizeSmsPhoneInput(phoneInput)
                  ? 'Получить новый код'
                  : 'Получить код'
                : 'Войти'}
            <ArrowRight size={19} aria-hidden="true" />
          </button>
          {!primary && (
            <button
              type="button"
              className={styles.reset}
              disabled={busy}
              onClick={() => {
                if (step.method === 'sms' && step.resendAfter > Date.now()) {
                  setPause({
                    method: 'phone',
                    phone: step.phone,
                    until: step.resendAfter,
                    message: limitMessages.cooldown,
                  });
                }
                changeStep({
                  method: step.method === 'sms' ? 'phone' : 'password',
                });
              }}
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
