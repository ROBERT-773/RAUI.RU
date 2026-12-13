'use client';

import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import Account, { type AccountUser } from './account';
import NewPasswordFields from './new-password-fields';
import { validRegistrationName } from './registration-fields';
import PhoneOtpForm from './phone-otp-form';
import RegistrationDocuments, {
  signupDocumentsAccepted,
  signupRegistrationAcceptance,
} from './registration-documents';
import { ApiError, api, setCsrf } from '../lib/client';
import auth from './auth-dialog.module.css';

type Preview = {
  organizationName: string;
  role: 'admin' | 'member';
  needsPhone: boolean;
  canAccept: boolean;
  accepted: boolean;
};

const inbox = 'v1/me/organization-email-invitations';
const invitationAuth = 'v1/auth/organization-email-invitations';
const roles = { admin: 'Администратор', member: 'Риелтор' };

type SignInCapabilities = {
  smsAvailable: boolean;
  emailAvailable: boolean;
  resetLinkAvailable: boolean;
};

function readToken() {
  const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
  return /^[\w-]{43}$/.test(token) ? token : '';
}

function subscribeToToken(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function PhoneConfirmation({
  onConfirmed,
  onSessionExpired,
}: {
  onConfirmed: () => void;
  onSessionExpired: () => void;
}) {
  const [capability, setCapability] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void api<{ numericOtp: { available: boolean } }>(
      'v1/auth/verification/phone/capabilities',
    )
      .then(({ numericOtp }) => {
        if (active) setCapability(numericOtp.available);
      })
      .catch(() => {
        if (active) setCapability(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (capability === null)
    return <p role="status">Проверяем доступность СМС…</p>;
  if (!capability)
    return <p role="alert">СМС сейчас недоступны. Откройте ссылку позже.</p>;
  return (
    <PhoneOtpForm
      onConfirmed={onConfirmed}
      onSessionExpired={onSessionExpired}
    />
  );
}

function Invitation({
  token,
  user,
  onSessionExpired,
}: {
  token: string;
  user: AccountUser;
  onSessionExpired: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locking = useRef(false);
  const canLoad =
    Boolean(user.email_verified_at) && user.documentsAccepted !== false;
  const retry = () => {
    setError('');
    setPreview(undefined);
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    if (!canLoad) return;
    let active = true;
    void api<Preview>(
      `${inbox}/preview`,
      'POST',
      { token },
      { requireSession: true },
    )
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401)
          onSessionExpired();
        else if (cause instanceof ApiError && cause.status === 404)
          setError(
            'Ссылка недоступна. Проверьте, что вошли с почтой, на которую пришло приглашение, или попросите новую ссылку.',
          );
        else setError('Не удалось открыть приглашение. Попробуйте ещё раз.');
      });
    return () => {
      active = false;
    };
  }, [attempt, canLoad, onSessionExpired, token]);

  async function accept(phoneJustConfirmed = false) {
    if (
      locking.current ||
      !preview ||
      preview.accepted ||
      !preview.canAccept ||
      (preview.needsPhone && !phoneJustConfirmed)
    )
      return;
    locking.current = true;
    setBusy(true);
    setError('');
    try {
      await api(`${inbox}/accept`, 'POST', { token }, { requireSession: true });
      setPreview({ ...preview, needsPhone: false, accepted: true });
    } catch (cause) {
      if (phoneJustConfirmed) setPreview({ ...preview, needsPhone: false });
      if (cause instanceof ApiError && cause.status === 401) onSessionExpired();
      else if (cause instanceof ApiError && cause.status === 404)
        setError(
          'Приглашение больше недоступно. Попросите агентство прислать новую ссылку.',
        );
      else setError('Не удалось принять приглашение. Попробуйте ещё раз.');
    } finally {
      locking.current = false;
      setBusy(false);
    }
  }

  if (!canLoad)
    return (
      <>
        <p>
          Подтвердите адрес почты из приглашения и завершите настройку аккаунта.
        </p>
        <Link href="/account?section=contacts" target="_blank" rel="noopener">
          Открыть настройки аккаунта
        </Link>
        <button type="button" onClick={onSessionExpired}>
          Проверить ещё раз
        </button>
      </>
    );

  if (!preview)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button type="button" onClick={retry}>
          Повторить
        </button>
      </>
    ) : (
      <p role="status">Проверяем приглашение…</p>
    );

  return (
    <>
      <p>
        Агентство <strong>{preview.organizationName}</strong>
      </p>
      <p>Роль: {roles[preview.role]}</p>
      {preview.accepted ? (
        <>
          <p role="status">Приглашение принято.</p>
          <Link
            className={auth.primaryAction}
            href="/account?section=organizations"
          >
            Открыть кабинет
          </Link>
        </>
      ) : preview.needsPhone ? (
        busy ? (
          <p role="status" className={auth.withProgress}>
            <LoaderCircle
              className={auth.progressIcon}
              size={16}
              aria-hidden="true"
            />
            Подключаем к агентству…
          </p>
        ) : (
          <>
            <p role="status">
              Ожидает подтверждения телефона. Доступ в агентство откроется после
              СМС.
            </p>
            <h2>Подтвердите номер телефона</h2>
            <PhoneConfirmation
              onConfirmed={() =>
                preview.canAccept ? void accept(true) : retry()
              }
              onSessionExpired={onSessionExpired}
            />
          </>
        )
      ) : !preview.canAccept ? (
        <p role="status">
          Принять приглашение можно после подтверждения аккаунта.
        </p>
      ) : (
        <>
          <p>Телефон подтверждён.</p>
          <button
            type="button"
            className={`${auth.primaryAction} ${auth.withProgress}`}
            onClick={() => void accept()}
            disabled={busy}
          >
            {busy && (
              <LoaderCircle
                className={auth.progressIcon}
                size={16}
                aria-hidden="true"
              />
            )}
            {busy ? 'Принимаем приглашение…' : 'Принять приглашение'}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </>
  );
}

function InviteRegistration({
  token,
  onAuthenticated,
  onSignIn,
}: {
  token: string;
  onAuthenticated: (user: AccountUser) => void;
  onSignIn: () => void;
}) {
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signupDocumentsReady, setSignupDocumentsReady] = useState(false);
  const [nameReady, setNameReady] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const nameErrorId = useId();
  const nameInvalid = nameTouched && !nameReady;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    if (!signupDocumentsAccepted(form)) return;
    const displayName = String(form.get('displayName') ?? '').trim();
    const password = String(form.get('password') ?? '');
    if (!validRegistrationName(displayName)) {
      setNameReady(false);
      setNameTouched(true);
      return;
    }
    if (password !== form.get('confirmation')) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const { user, csrfToken } = await api<{
        user: AccountUser;
        csrfToken: string;
      }>(`${invitationAuth}/register`, 'POST', {
        token,
        displayName,
        password,
        acceptance: signupRegistrationAcceptance(form),
      });
      try {
        setCsrf(csrfToken);
      } catch {
        // The existing client requests a fresh CSRF token if storage is unavailable.
      }
      onAuthenticated(user);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 409
          ? 'Для этой почты уже есть аккаунт. Войдите с паролем, чтобы продолжить.'
          : cause instanceof ApiError && cause.status === 404
            ? 'Ссылка недоступна. Попросите агентство прислать новое приглашение.'
            : 'Не удалось сохранить пароль. Проверьте данные и попробуйте ещё раз.',
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="invited-registration-title">
      <h2 id="invited-registration-title">Создать аккаунт по приглашению</h2>
      <p>
        Почта уже подтверждена ссылкой из письма. После создания пароля
        подтвердите телефон по СМС.
      </p>
      <form
        className="account-form"
        onSubmit={submit}
        aria-busy={busy || undefined}
      >
        <label>
          Имя
          <input
            name="displayName"
            autoComplete="given-name"
            aria-invalid={nameInvalid || undefined}
            aria-describedby={nameInvalid ? nameErrorId : undefined}
            onBlur={() => setNameTouched(true)}
            onChange={(event) =>
              setNameReady(validRegistrationName(event.currentTarget.value))
            }
            minLength={2}
            maxLength={100}
            disabled={busy}
            required
          />
        </label>
        {nameInvalid && (
          <p className="registration-field-error" role="alert" id={nameErrorId}>
            Введите имя, в котором есть хотя бы две буквы.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <NewPasswordFields
          busy={busy}
          allowSave={signupDocumentsReady && nameReady}
          secondaryAction={
            <button
              type="button"
              className="auth-secondary"
              disabled={busy}
              onClick={onSignIn}
            >
              Войти в существующий аккаунт
            </button>
          }
        >
          <RegistrationDocuments
            disabled={busy}
            signup
            onRequiredChange={setSignupDocumentsReady}
          />
        </NewPasswordFields>
      </form>
    </section>
  );
}

export default function OrganizationEmailAcceptance(
  channels: SignInCapabilities,
) {
  const token = useSyncExternalStore(subscribeToToken, readToken, () => null);
  return (
    <section className={auth.content} aria-labelledby="agency-invitation-title">
      <h1 id="agency-invitation-title">Приглашение в агентство</h1>
      {token === null ? (
        <p role="status">Открываем приглашение…</p>
      ) : token === '' ? (
        <p>Откройте полную ссылку из письма агентства.</p>
      ) : (
        <ValidatedInvitation key={token} token={token} channels={channels} />
      )}
    </section>
  );
}

function ValidatedInvitation({
  token,
  channels,
}: {
  token: string;
  channels: SignInCapabilities;
}) {
  const [validation, setValidation] = useState<
    'checking' | 'allowed' | 'closed' | 'error'
  >('checking');
  const [attempt, setAttempt] = useState(0);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [registering, setRegistering] = useState(false);
  useEffect(() => {
    let active = true;
    void api<{ valid: boolean }>(`${invitationAuth}/validate`, 'POST', {
      token,
    })
      .then(({ valid }) => {
        if (active) setValidation(valid ? 'allowed' : 'closed');
      })
      .catch(() => {
        if (active) setValidation('error');
      });
    return () => {
      active = false;
    };
  }, [attempt, token]);

  if (validation === 'checking') return <p role="status">Проверяем ссылку…</p>;
  if (validation === 'closed')
    return (
      <p role="alert">
        Ссылка недоступна. Попросите агентство прислать новое приглашение.
      </p>
    );
  if (validation === 'error')
    return (
      <>
        <p role="alert">Не удалось проверить ссылку. Попробуйте ещё раз.</p>
        <button
          type="button"
          onClick={() => {
            setValidation('checking');
            setAttempt((previous) => previous + 1);
          }}
        >
          Повторить
        </button>
      </>
    );
  if (user)
    return (
      <Invitation
        key={user.id}
        token={token}
        user={user}
        onSessionExpired={() => {
          setRegistering(false);
          setUser(null);
        }}
      />
    );
  if (registering)
    return (
      <InviteRegistration
        token={token}
        onAuthenticated={setUser}
        onSignIn={() => setRegistering(false)}
      />
    );
  return (
    <>
      <p>
        Войдите с почтой, на которую пришло приглашение, или создайте аккаунт по
        ссылке из письма.
      </p>
      <button
        type="button"
        className={auth.primaryAction}
        onClick={() => setRegistering(true)}
      >
        Создать аккаунт по приглашению
      </button>
      <Account
        compactEntry
        entryTitle="Вход в РАУИ"
        onAuthenticated={setUser}
        {...channels}
      />
    </>
  );
}
