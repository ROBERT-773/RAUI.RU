'use client';
import { Button } from '@raui/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, setCsrf } from '../lib/client';
import { SignInByCode } from './phone-sign-in';
import type { PasswordChangeMode } from './account-password';

export interface PendingEmailChange {
  id: string;
  email: string;
  expiresAt: string;
  resendAt: string;
}
interface Props {
  userId: string;
  email: string;
  phone?: string | undefined;
  mode: PasswordChangeMode;
  correcting?: boolean;
  autoEdit?: boolean;
  pending: PendingEmailChange | null;
  onPending: (value: PendingEmailChange | null) => void;
  onSessionExpired: () => void;
}
export default function AccountEmailChange({
  userId,
  email,
  phone,
  mode,
  correcting = false,
  autoEdit = false,
  pending,
  onPending,
  onSessionExpired,
}: Props) {
  const [edit, setEdit] = useState(autoEdit),
    [sms, setSms] = useState(false);
  const [proof, setProof] = useState<{
    serverMode: PasswordChangeMode;
    needsPassword: boolean;
  } | null>(null);
  const needsPassword =
    proof?.serverMode === mode
      ? proof.needsPassword
      : mode === 'current-password';
  const [destination, setDestination] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false),
    [now, setNow] = useState(Date.now);
  const [limitedUntil, setLimitedUntil] = useState(0);
  const locked = useRef(false),
    mounted = useRef(true);
  const resendAt = Math.max(
    limitedUntil,
    pending ? Date.parse(pending.resendAt) : 0,
  );
  const expiresAt = pending ? Date.parse(pending.expiresAt) : 0;
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const livePending = pending && expiresAt > now ? pending : null;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!resendAt && !expiresAt) return;
    let timer: number;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      const delay =
        time < resendAt ? Math.min(1000, resendAt - time) : expiresAt - time;
      if (delay > 0) timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timer);
  }, [resendAt, expiresAt]);
  async function run(
    action: 'start' | 'resend' | 'cancel',
    event?: FormEvent<HTMLFormElement>,
  ) {
    event?.preventDefault();
    if (
      locked.current ||
      (action !== 'start' && !livePending) ||
      (action !== 'cancel' && Date.now() < resendAt)
    )
      return;
    const form = event ? new FormData(event.currentTarget) : null;
    const address = destination.trim().toLowerCase();
    if (action === 'start' && address === email.toLowerCase()) {
      setError('Этот адрес уже служит для входа.');
      return;
    }
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'cancel') {
        await api('v1/auth/email-change', 'DELETE', {
          expectedUserId: userId,
          id: livePending!.id,
        });
        if (mounted.current) {
          onPending(null);
          setEdit(false);
          setNotice('Запрос на смену почты отменён.');
        }
      } else {
        const value =
          action === 'start'
            ? await api<PendingEmailChange>('v1/auth/email-change', 'POST', {
                expectedUserId: userId,
                email: address,
                ...(needsPassword && {
                  currentPassword: String(form?.get('password') ?? ''),
                }),
              })
            : await api<PendingEmailChange>(
                'v1/auth/email-change/resend',
                'POST',
                { expectedUserId: userId, id: livePending!.id },
              );
        if (mounted.current) {
          onPending(value);
          setEdit(false);
          setDestination('');
          setNotice(
            action === 'resend'
              ? 'Новое письмо отправлено.'
              : 'Письмо для подтверждения отправлено.',
          );
        }
      }
    } catch (e) {
      if (!mounted.current) return;
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 401) {
        onSessionExpired();
        return;
      }
      if (status === 403) {
        setProof({ serverMode: mode, needsPassword: true });
        setError('Подтвердите текущий пароль или войдите по коду ещё раз.');
      } else if (status === 429) {
        if (e instanceof ApiError && e.retryAfterSeconds)
          setLimitedUntil(Date.now() + e.retryAfterSeconds * 1000);
        setError('Слишком много попыток. Попробуйте позже.');
      } else {
        try {
          const current = await api<{
            id: string;
            pendingEmailChange: PendingEmailChange | null;
          }>('v1/auth/me');
          if (!mounted.current) return;
          if (current.id !== userId) {
            onSessionExpired();
            return;
          }
          onPending(current.pendingEmailChange);
          if (
            status !== 409 &&
            status !== 503 &&
            ((action === 'start' &&
              current.pendingEmailChange?.email === address) ||
              (action === 'cancel' && !current.pendingEmailChange) ||
              (action === 'resend' &&
                current.pendingEmailChange?.email === livePending?.email &&
                current.pendingEmailChange?.id !== livePending?.id))
          ) {
            setEdit(false);
            setNotice('Состояние запроса обновлено.');
            return;
          }
        } catch (refreshError) {
          if (
            mounted.current &&
            refreshError instanceof ApiError &&
            refreshError.status === 401
          ) {
            onSessionExpired();
            return;
          }
        }
        if (mounted.current)
          setError(
            status === 409
              ? action === 'start'
                ? 'Этот адрес недоступен. Укажите другую почту.'
                : 'Запрос изменился. Проверьте его состояние.'
              : status === 503
                ? 'Отправка письма временно недоступна. Попробуйте позже.'
                : 'Не удалось выполнить действие. Попробуйте ещё раз.',
          );
      }
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div className="account-compact-settings">
      {pending && !livePending && !edit && (
        <p role="status">
          Срок действия ссылки для {pending.email} истёк. Проверьте адрес и
          запросите новое письмо.
        </p>
      )}
      {livePending && (
        <>
          <p>
            Откройте последнее письмо РАУИ на{' '}
            <strong>{livePending.email}</strong>. Ссылка действует 24 часа.
            {email && ' До подтверждения для входа действует прежняя почта.'}
          </p>
          <div className="actions">
            <Button
              type="button"
              disabled={busy || wait > 0}
              onClick={() => void run('resend')}
            >
              Отправить письмо повторно
              {wait > 0 ? ' (' + wait + '\u00a0с)' : ''}
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void run('cancel')}
            >
              Отменить смену почты
            </Button>
          </div>
        </>
      )}
      {sms && phone ? (
        <SignInByCode<{ id: string }>
          channel="phone"
          fixedDestination={phone}
          recoveryMode
          onOther={() => setSms(false)}
          onSession={(session) => {
            if (session.user.id !== userId) {
              window.location.replace('/account');
              return;
            }
            try {
              setCsrf(session.csrfToken);
            } catch {
              /* The client can recover CSRF from the new session. */
            }
            setProof({ serverMode: mode, needsPassword: false });
            setSms(false);
            setError('');
          }}
        />
      ) : edit ? (
        <form
          className="account-form account-compact-settings"
          onSubmit={(event) => void run('start', event)}
        >
          <label>
            Новый адрес почты
            <input
              type="email"
              name="email"
              autoComplete="email"
              autoCapitalize="none"
              required
              maxLength={254}
              value={destination}
              autoFocus
              disabled={busy}
              onChange={(event) => setDestination(event.currentTarget.value)}
            />
          </label>
          {needsPassword && (
            <label>
              Текущий пароль
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                maxLength={128}
                required
                disabled={busy}
              />
            </label>
          )}
          {needsPassword && phone && (
            <Button type="button" disabled={busy} onClick={() => setSms(true)}>
              Подтвердить вход по SMS
            </Button>
          )}
          <div className="actions">
            <Button type="submit" disabled={busy || wait > 0}>
              {email ? 'Отправить ссылку на новый адрес' : 'Отправить ссылку'}
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                setEdit(false);
                setError('');
              }}
            >
              Отмена
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            setEdit(true);
            setDestination(pending?.email ?? (correcting ? email : ''));
            setError('');
            setNotice('');
          }}
        >
          {pending && !livePending
            ? 'Запросить новую ссылку'
            : !email && !livePending
              ? 'Добавить почту'
              : correcting || livePending
                ? 'Исправить адрес почты'
                : 'Изменить почту'}
        </Button>
      )}
      {notice && <p role="status">{notice}</p>}
      {!livePending && wait > 0 && (
        <p role="timer">Повторная отправка через {wait} с.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
