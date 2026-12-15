'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@raui/ui';
import { api, ApiError, setCsrf } from '../lib/client';
import NewPasswordFields from './new-password-fields';
import styles from './auth-dialog.module.css';

export default function PasswordRecovery({
  confirm = false,
  embedded = false,
}: {
  confirm?: boolean;
  embedded?: boolean;
}) {
  const [linkVersion, setLinkVersion] = useState(0);
  useEffect(() => {
    if (!confirm) return;
    const openLink = () => setLinkVersion((version) => version + 1);
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, [confirm]);
  return (
    <RecoveryForm key={linkVersion} confirm={confirm} embedded={embedded} />
  );
}

function RecoveryForm({
  confirm,
  embedded,
}: {
  confirm: boolean;
  embedded: boolean;
}) {
  const [token, setToken] = useState<string | null>(null);
  const capturedToken = useRef<string | null>(null);
  const [ready, setReady] = useState(!confirm);
  const [busy, setBusy] = useState(false);
  const [emailValid, setEmailValid] = useState(false);
  const submitting = useRef(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [minimum, setMinimum] = useState(8);
  useEffect(() => {
    if (!confirm) return;
    if (capturedToken.current === null) {
      capturedToken.current =
        new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
    }
    setToken(
      /^[A-Za-z0-9_-]{43}$/.test(capturedToken.current)
        ? capturedToken.current
        : null,
    );
    setReady(true);
  }, [confirm]);

  return (
    <section
      className={embedded ? styles.embeddedRecovery : styles.content}
      aria-label="Восстановление доступа"
    >
      <h1>{confirm ? 'Новый пароль' : 'Восстановить пароль'}</h1>
      {!ready ? (
        <p role="status">Проверяем ссылку…</p>
      ) : complete ? (
        <p role="status">
          {confirm
            ? 'Пароль изменён. Войдите с новым паролем.'
            : 'Если аккаунт с этим email существует, мы отправим ссылку для восстановления. Ссылка действует 15 минут.'}
        </p>
      ) : confirm && !token ? (
        <p role="alert">
          Ссылка недействительна. Запросите новую ссылку для восстановления.
        </p>
      ) : (
        <form
          className="account-form"
          onChange={() => {
            if (confirm && error) setError('');
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (submitting.current) return;
            const form = new FormData(event.currentTarget);
            setError('');
            const password = String(form.get('password') ?? '');
            if (confirm && password !== form.get('confirmation')) {
              setError('Пароли не совпадают.');
              return;
            }
            if (
              confirm &&
              (password.length < minimum || password.length > 128)
            ) {
              setError(
                `Пароль должен содержать от ${minimum} до 128 символов.`,
              );
              return;
            }
            submitting.current = true;
            setBusy(true);
            try {
              if (confirm) {
                await api('v1/auth/password-reset/confirm', 'POST', {
                  token,
                  password,
                });
                try {
                  setCsrf('');
                } catch {
                  // Storage can be unavailable; the API already changed the password.
                  // setCsrf clears its in-memory value before attempting persistence.
                }
                setToken(null);
                capturedToken.current = '';
              } else {
                await api('v1/auth/password-reset', 'POST', {
                  email: String(form.get('email') ?? '').trim(),
                });
              }
              setComplete(true);
            } catch (failure) {
              if (
                confirm &&
                failure instanceof ApiError &&
                failure.status === 422
              ) {
                setMinimum(12);
                setError(
                  'Для служебного аккаунта нужен пароль от 12 символов.',
                );
                return;
              }
              setError(
                confirm
                  ? 'Не удалось изменить пароль. Ссылка могла истечь или уже использоваться. Запросите новую ссылку или попробуйте позже.'
                  : 'Не удалось отправить запрос. Попробуйте позже.',
              );
            } finally {
              submitting.current = false;
              setBusy(false);
            }
          }}
        >
          {confirm ? (
            <NewPasswordFields busy={busy} minimum={minimum}>
              <p>
                После смены пароля потребуется войти снова на всех устройствах.
              </p>
              {error && <p role="alert">{error}</p>}
            </NewPasswordFields>
          ) : (
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                onChange={(event) =>
                  setEmailValid(
                    event.currentTarget.validity.valid &&
                      !!event.currentTarget.value.trim(),
                  )
                }
                maxLength={254}
                required
                disabled={busy}
              />
            </label>
          )}
          {!confirm && (
            <>
              <Button
                className={'primary ' + styles.recoveryAction}
                type="submit"
                disabled={busy || !emailValid}
              >
                {busy ? 'Отправляем…' : 'Отправить ссылку'}
              </Button>
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </form>
      )}
      {confirm && !complete && (
        <p>
          <Link href="/account/forgot-password">Запросить новую ссылку</Link>
        </p>
      )}
      <p>
        <Link href="/account">Войти в аккаунт</Link>
      </p>
    </section>
  );
}
