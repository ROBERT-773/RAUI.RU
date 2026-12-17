'use client';

import Link from 'next/link';
import { Check, LoaderCircle, Mail, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import { editPhoneInput, normalizeSmsPhoneInput } from '../lib/phone-input';
import {
  readPendingPasswordRecovery,
  writePendingPasswordRecovery,
  type RecoveryChallenge,
  type RecoveryChannel,
} from '../lib/pending-password-recovery';
import BrandLogo from './brand-logo';
import NewPasswordFields from './new-password-fields';
import PasswordRecovery from './password-recovery';
import { CodeDialog } from './sign-in-code-dialog';
import auth from './auth-dialog.module.css';
import styles from './recovery-wizard.module.css';

type Method = RecoveryChannel | 'email-link';
const recoveryPath = 'v1/auth/password-reset/code';

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export default function RecoveryWizard({
  smsAvailable,
  emailAvailable,
  resetLinkAvailable,
  preferLink = false,
}: {
  smsAvailable: boolean;
  emailAvailable: boolean;
  resetLinkAvailable: boolean;
  preferLink?: boolean;
}) {
  const methods = [
    ...(smsAvailable
      ? [{ value: 'phone' as const, label: 'SMS', icon: MessageSquare }]
      : []),
    ...(emailAvailable
      ? [{ value: 'email' as const, label: 'Код на почту', icon: Mail }]
      : []),
    ...(resetLinkAvailable
      ? [{ value: 'email-link' as const, label: 'Ссылка на почту', icon: Mail }]
      : []),
  ];
  const [method, setMethod] = useState<Method | undefined>(
    preferLink && resetLinkAvailable ? 'email-link' : methods[0]?.value,
  );
  const [destination, setDestination] = useState('');
  const [challenge, setChallenge] = useState<RecoveryChallenge | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [action, setAction] = useState<'send' | 'verify' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const request = useRef(false);
  const browser = useRef('');
  const lastSend = useRef<{
    key: string;
    destination: string;
    channel: RecoveryChannel;
    challengeId: string | null;
    expiresAt: number;
  } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const step = complete ? 4 : proof ? 3 : challenge ? 2 : 1;
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const busy = action !== null;

  useEffect(() => {
    if (preferLink && resetLinkAvailable) return;
    const timer = window.setTimeout(() => {
      const pending = readPendingPasswordRecovery();
      if (!pending) return;
      if (pending.channel === 'phone' ? !smsAvailable : !emailAvailable) return;
      browser.current = pending.browserKey;
      setMethod(pending.channel);
      setDestination(pending.destination);
      setChallenge(pending.challenge);
    });
    return () => window.clearTimeout(timer);
  }, [emailAvailable, preferLink, resetLinkAvailable, smsAvailable]);

  useEffect(() => {
    if (!challenge) return;
    const expiresAt = Date.parse(challenge.expiresAt);
    const timer = window.setTimeout(
      () => {
        writePendingPasswordRecovery(null);
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [challenge]);

  useEffect(() => {
    if (step > 2) title.current?.focus();
  }, [step]);
  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= retryAt) {
        setRetryAt(0);
        setError('');
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  function discardChallenge() {
    lastSend.current = null;
    browser.current = '';
    writePendingPasswordRecovery(null);
    setChallenge(null);
  }

  function changeDestination(value: string) {
    discardChallenge();
    setDestination(value);
    setRetryAt(0);
    setError('');
  }

  function failureMessage(failure: unknown, fallback: string) {
    if (!(failure instanceof ApiError)) return fallback;
    if (failure.status === 429) {
      const time = Date.now();
      setNow(time);
      setRetryAt(time + (failure.retryAfterSeconds ?? 60) * 1000);
    }
    return [400, 429, 503].includes(failure.status)
      ? failure.message
      : fallback;
  }

  async function sendCode(another: boolean) {
    if (
      !method ||
      method === 'email-link' ||
      request.current ||
      retryAt > Date.now()
    )
      return;
    const address =
      method === 'phone'
        ? normalizeSmsPhoneInput(destination)
        : destination.trim().toLowerCase();
    if (!address) {
      setError('Введите 10 цифр после +7.');
      return;
    }
    browser.current ||= randomKey();
    const started = Date.now();
    const previous = lastSend.current;
    const challengeId = another ? (challenge?.challengeId ?? null) : null;
    const idempotencyKey =
      previous?.destination === address &&
      previous.channel === method &&
      previous.challengeId === challengeId &&
      previous.expiresAt > started
        ? previous.key
        : randomKey();
    lastSend.current = {
      key: idempotencyKey,
      destination: address,
      channel: method,
      challengeId,
      expiresAt:
        previous?.key === idempotencyKey
          ? previous.expiresAt
          : started + 15 * 60_000,
    };
    request.current = true;
    setAction('send');
    setError('');
    try {
      const result = await api<RecoveryChallenge>(
        recoveryPath,
        'POST',
        {
          channel: method,
          destination: address,
          browserKey: browser.current,
        },
        { idempotencyKey },
      );
      if (Date.parse(result.expiresAt) <= Date.now()) {
        discardChallenge();
        setError('Срок действия кода истёк. Запросите новый код.');
        return;
      }
      writePendingPasswordRecovery({
        channel: method,
        destination: address,
        browserKey: browser.current,
        challenge: result,
      });
      setDestination(address);
      setChallenge(result);
    } catch (failure) {
      const message = failureMessage(
        failure,
        'Не удалось отправить код. Попробуйте ещё раз.',
      );
      setError(message);
      if (failure instanceof ApiError && failure.status === 429)
        discardChallenge();
    } finally {
      request.current = false;
      setAction(null);
    }
  }

  async function verifyCode(code: string) {
    if (!challenge || request.current) return;
    request.current = true;
    setAction('verify');
    setError('');
    try {
      const result = await api<{ resetToken: string }>(
        recoveryPath + '/verify',
        'POST',
        {
          challengeId: challenge.challengeId,
          browserKey: browser.current,
          code,
        },
      );
      setChallenge(null);
      setProof(result.resetToken);
    } catch (failure) {
      setError(
        failureMessage(
          failure,
          'Не удалось проверить код. Попробуйте ещё раз.',
        ),
      );
      if (failure instanceof ApiError && failure.status === 429) {
        discardChallenge();
      }
    } finally {
      request.current = false;
      setAction(null);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proof || request.current) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (
      password.length < 8 ||
      password.length > 128 ||
      password !== form.get('confirmation')
    ) {
      setError('Проверьте длину пароля и повторите его без ошибок.');
      return;
    }
    request.current = true;
    setAction('save');
    setError('');
    try {
      await api(recoveryPath + '/confirm', 'POST', {
        resetToken: proof,
        browserKey: browser.current,
        password,
      });
      discardChallenge();
      setProof(null);
      setComplete(true);
    } catch (failure) {
      setError(
        failureMessage(
          failure,
          'Не удалось сохранить пароль. Попробуйте ещё раз.',
        ),
      );
      if (
        failure instanceof ApiError &&
        [400, 401, 403].includes(failure.status)
      ) {
        discardChallenge();
        setProof(null);
      }
    } finally {
      request.current = false;
      setAction(null);
    }
  }

  return (
    <section
      className={`${auth.content} ${styles.card}`}
      aria-label="Восстановление пароля"
    >
      <BrandLogo />
      {method && (
        <ol className={styles.steps} aria-label="Этапы восстановления">
          {['Контакт', 'Подтверждение', 'Новый пароль'].map((label, index) => (
            <li
              key={label}
              aria-current={step === index + 1 ? 'step' : undefined}
            >
              <span className={styles.stepNumber} aria-hidden="true">
                {step > index + 1 ? <Check size={14} /> : index + 1}
              </span>
              <span className={styles.stepLabel}>{label}</span>
            </li>
          ))}
        </ol>
      )}
      {complete ? (
        <div className={styles.stepPanel} key="complete">
          <h1 ref={title} tabIndex={-1}>
            Пароль обновлён
          </h1>
          <p>Войдите на всех устройствах с новым паролем.</p>
          <Link className={styles.primaryLink} href="/account">
            Войти с новым паролем
          </Link>
        </div>
      ) : proof ? (
        <div className={styles.stepPanel} key="password">
          <h1 ref={title} tabIndex={-1}>
            Задайте новый пароль
          </h1>
          <form
            className="account-form"
            onSubmit={(event) => void savePassword(event)}
          >
            <NewPasswordFields busy={busy}>
              {error && <p role="alert">{error}</p>}
            </NewPasswordFields>
          </form>
        </div>
      ) : (
        <div className={styles.stepPanel} key="contact">
          {method !== 'email-link' && <h1>Восстановить доступ</h1>}
          {methods.length > 1 && (
            <div
              className={styles.methods}
              role="group"
              aria-label="Способ восстановления"
            >
              {methods.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  disabled={busy || Boolean(challenge)}
                  aria-pressed={method === value}
                  onClick={() => {
                    if (value === method) return;
                    setMethod(value);
                    changeDestination('');
                  }}
                >
                  <Icon size={16} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
          )}
          {method === 'email-link' ? (
            <PasswordRecovery embedded />
          ) : method ? (
            <>
              <form
                className="account-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendCode(false);
                }}
              >
                <label>
                  {method === 'phone' ? 'Телефон' : 'Email'}
                  <input
                    key={method}
                    type={method === 'phone' ? 'tel' : 'email'}
                    autoComplete={method === 'phone' ? 'tel' : 'email'}
                    maxLength={method === 'phone' ? 24 : 254}
                    value={destination || (method === 'phone' ? '+7' : '')}
                    required
                    disabled={busy || Boolean(challenge)}
                    onPaste={(event) => {
                      if (method !== 'phone' || busy || challenge) return;
                      const field = event.currentTarget;
                      const replacingNumber =
                        field.selectionEnd === field.value.length &&
                        (field.selectionStart === 0 ||
                          (field.value.startsWith('+7') &&
                            field.selectionStart === 2));
                      if (field.value !== '+7' && !replacingNumber) return;
                      const pasted = normalizeSmsPhoneInput(
                        event.clipboardData.getData('text'),
                      );
                      if (!pasted) return;
                      event.preventDefault();
                      changeDestination(pasted);
                    }}
                    onChange={(event) => {
                      const value = event.target.value;
                      // Leave a bare country code intact until all eleven digits arrive.
                      if (method !== 'phone' || value.startsWith('7')) {
                        changeDestination(value);
                        return;
                      }
                      // An empty state means the displayed +7 is implicit. After an
                      // explicit prefix the next 8 belongs to the subscriber.
                      changeDestination(
                        value === '+7' && destination.length > 2
                          ? ''
                          : editPhoneInput(value, destination === ''),
                      );
                    }}
                  />
                </label>
                <p>
                  {method === 'phone'
                    ? 'Код придёт на подтверждённый номер.'
                    : 'Код придёт на подтверждённую почту.'}
                </p>
                <button
                  type="submit"
                  className={auth.withProgress}
                  disabled={
                    busy ||
                    remaining > 0 ||
                    !destination ||
                    (method === 'phone' && !normalizeSmsPhoneInput(destination))
                  }
                >
                  {action === 'send' && (
                    <LoaderCircle
                      className={auth.progressIcon}
                      size={16}
                      aria-hidden="true"
                    />
                  )}
                  {action === 'send' ? 'Отправляем…' : 'Получить код'}
                </button>
                {remaining > 0 && (
                  <p>
                    Следующий запрос после{' '}
                    {new Date(retryAt).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    .
                  </p>
                )}
                {!challenge && error && (
                  <p
                    className={styles.recoveryError}
                    data-cooldown={remaining > 0 || undefined}
                    role="alert"
                  >
                    {error}
                  </p>
                )}
              </form>
              {challenge && (
                <CodeDialog
                  key={challenge.challengeId}
                  channel={method}
                  destination={destination}
                  delivery="unknown"
                  expiresAt={challenge.expiresAt}
                  resendAfter={challenge.resendAfter}
                  verifying={action === 'verify'}
                  sending={action === 'send'}
                  uncertainResend={false}
                  verificationFailed={Boolean(error)}
                  error={error}
                  onConfirm={(code) => void verifyCode(code)}
                  onResend={() => void sendCode(true)}
                  onClose={() => {
                    if (request.current) return;
                    discardChallenge();
                    setError('');
                  }}
                />
              )}
            </>
          ) : (
            <p>
              Отправка кодов и писем для восстановления временно недоступна.
              Попробуйте позже.
            </p>
          )}
          {method !== 'email-link' && (
            <Link
              className={`auth-secondary ${styles.returnLink}`}
              href="/account"
            >
              Вернуться ко входу
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
