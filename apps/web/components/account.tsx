'use client';
import { recordStatisticsGoal } from '../lib/metrika';
import { Button } from '@raui/ui';
import { LoaderCircle } from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { GuestRegistrationProbe } from './account-document-gate';
import { api, ApiError, setCsrf } from '../lib/client';
import type { AccountTab as Tab } from '../lib/account-tabs';
import type { DeskPage } from './partner-desk';
import type { AgentSection } from './agent-desk';
import { isWorkspaceRole, sessionExpired } from '../lib/account-workspace';
import { rememberPublishIntent } from '../lib/publish-intent';
import PhoneSignIn from './phone-sign-in';
import {
  readPendingSignInSms,
  writePendingSignInSms,
} from '../lib/pending-sign-in-sms';
import {
  rememberRegistrationDelivery,
  takeRegistrationDelivery,
  type RegistrationDelivery,
} from '../lib/registration-delivery';
import {
  signupDocumentsAccepted,
  signupRegistrationAcceptance,
} from './registration-documents';
import AuthEntryModes from './auth-entry-modes';
import { loginTitle } from './auth-dialog';
import authStyles from './auth-dialog.module.css';
import RegistrationFields, { signupFieldsValid } from './registration-fields';
import {
  SocialProfilePreview,
  useSocialProfileState,
} from './social-sign-in-options';
import EmailCodeSignIn from './email-code-sign-in';
import {
  announceFeedbackIdentityChange,
  resumeFeedbackAfterLogin,
} from '../lib/feedback-draft';
export interface AccountUser {
  id: string;
  documentsAccepted?: boolean;
  role: string;
  staffReadPermissions?: readonly string[];
  display_name: string;
  family_name?: string | null;
  patronymic?: string | null;
  public_id: string;
  email_verified_at?: string | null;
  phone_verified_at?: string | null;
  listing_contact_ready?: boolean;
  registration_approval_state?: 'pending' | 'approved' | 'rejected';
  registration_approval_reason?: string | null;
}

// Loading this boundary also loads the role workspaces. Never mount it for guests.
const AccountCabinet = dynamic(() => import('./account-cabinet'), {
  ssr: false,
  loading: () => <p role="status">Открываем кабинет…</p>,
});
function focusPasswordNotice(element: HTMLParagraphElement | null) {
  element?.focus();
}
export default function Account({
  initialRegister = false,
  continueListing = false,
  continueFeedback = false,
  initialTab = 'favorite',
  initialIncoming = false,
  deskPage = initialTab === 'favorite' ? 'home' : 'activity',
  initialThread = '',
  messagesOnly = false,
  initialContacts = false,
  agentSection,
  smsAvailable = false,
  emailAvailable = false,
  resetLinkAvailable = false,
  recoverAccess = false,
  compactEntry = false,
  entryTitle,
  socialStatus,
  onAuthenticated,
  renderEntry,
}: {
  initialRegister?: boolean;
  continueListing?: boolean;
  continueFeedback?: boolean;
  initialTab?: Tab;
  initialIncoming?: boolean;
  deskPage?: DeskPage;
  initialThread?: string;
  messagesOnly?: boolean;
  initialContacts?: boolean;
  agentSection?: AgentSection;
  smsAvailable?: boolean;
  emailAvailable?: boolean;
  resetLinkAvailable?: boolean;
  recoverAccess?: boolean;
  compactEntry?: boolean;
  entryTitle?: string;
  socialStatus?: 'profile-ready' | 'failed';
  onAuthenticated?: (user: AccountUser, newlyRegistered?: boolean) => void;
  renderEntry?: (content: ReactNode) => ReactNode;
} = {}) {
  const passwordInputId = useId();
  const probe = useContext(GuestRegistrationProbe);
  const gateChecksRegistration = Boolean(probe && initialRegister);
  const identifierEntry = compactEntry && !recoverAccess;
  const externalAccount = Boolean(onAuthenticated);
  const [emailDelivery, setEmailDelivery] = useState<RegistrationDelivery>();
  const [newRegistration, setNewRegistration] = useState(false);
  const [focusOnOpen, setFocusOnOpen] = useState(compactEntry);
  const notifyAuthenticated = useEffectEvent((sessionUser: AccountUser) => {
    if (newRegistration) {
      if (emailDelivery)
        rememberRegistrationDelivery(sessionUser.id, emailDelivery);
      onAuthenticated?.(sessionUser, true);
    } else onAuthenticated?.(sessionUser);
  });
  const [user, setUser] = useState<AccountUser | null>(null),
    [ownCheck, setSessionCheck] = useState<'checking' | 'ready' | 'failed'>(
      'checking',
    ),
    [sessionAttempt, setSessionAttempt] = useState(0),
    [notice, setNotice] = useState(''),
    [register, setRegister] = useState(initialRegister),
    [loginById, setLoginById] = useState(false),
    [identifier, setIdentifier] = useState(''),
    [signInMethod, setSignInMethod] = useState<
      'phone' | 'email' | 'password' | 'recovery'
    >(() =>
      initialRegister
        ? 'password'
        : recoverAccess &&
            ((smsAvailable && emailAvailable) ||
              (resetLinkAvailable && (smsAvailable || emailAvailable)))
          ? 'recovery'
          : identifierEntry
            ? smsAvailable && readPendingSignInSms()
              ? 'phone'
              : 'email'
            : smsAvailable
              ? 'phone'
              : identifierEntry || emailAvailable
                ? 'email'
                : 'password',
    ),
    [passwordVisible, setPasswordVisible] = useState(false),
    [passwordSubmitting, setPasswordSubmitting] = useState(false),
    [signupDocumentsReady, setSignupDocumentsReady] = useState(false),
    [signupFieldsReady, setSignupFieldsReady] = useState(false);
  const { profile: socialProfile, loading: socialProfileLoading } =
    useSocialProfileState(socialStatus === 'profile-ready', user?.id ?? null);
  const socialRegistration = register && socialProfile && !socialProfile.linked;
  const signupMode = socialRegistration ? 'social' : 'password';
  const sessionCheck =
    gateChecksRegistration && !user
      ? probe?.status === 'guest'
        ? 'ready'
        : 'checking'
      : ownCheck;
  const pendingProbe =
    gateChecksRegistration && !user && sessionCheck === 'checking';
  const preview = pendingProbe && register;
  const pausedLogin = pendingProbe && !register;
  const probeNotice =
    probe?.status === 'error' ? (
      <div role="alert">
        <p>{probe.message}</p>
        <Button type="button" onClick={probe.retry}>
          Повторить проверку
        </Button>
      </div>
    ) : (
      <p role="status">
        Проверяем аккаунт…{preview && ' Можно заполнять форму.'}
      </p>
    );
  const restoreRegistration = useCallback(
    (form: HTMLFormElement | null) => {
      if (!form || !gateChecksRegistration || !register) return;
      // Uncontrolled inputs can already contain user or autofill data at hydration.
      const data = new FormData(form);
      setSignupFieldsReady(signupFieldsValid(data, signupMode));
      setSignupDocumentsReady(signupDocumentsAccepted(data));
    },
    [gateChecksRegistration, register, signupMode],
  );
  const passwordRequestPending = useRef(false);
  const phoneLogin = identifierEntry && /^\+\d+$/.test(identifier);
  const identityEpoch = useRef(0);
  const feedbackUser = continueFeedback ? user?.id : undefined;
  useEffect(() => {
    if (externalAccount && user) notifyAuthenticated(user);
  }, [externalAccount, user]);
  useEffect(() => {
    if (feedbackUser) resumeFeedbackAfterLogin(feedbackUser);
  }, [feedbackUser]);

  function resetEntry() {
    identityEpoch.current++;
    setEmailDelivery(undefined);
    setNewRegistration(false);
    setPasswordVisible(false);
    setSignupDocumentsReady(false);
    setSignupFieldsReady(false);
    setNotice('');
    setRegister(false);
    setLoginById(false);
    setIdentifier('');
    if (identifierEntry) setSignInMethod('email');
  }
  function enterSession(
    session: { user: AccountUser; csrfToken: string },
    newlyRegistered = false,
  ) {
    if (continueListing) rememberPublishIntent(session.user.id);
    writePendingSignInSms(null);
    resetEntry();
    setNewRegistration(newlyRegistered);
    setCsrf(session.csrfToken);
    setUser(session.user);
    setSessionCheck('ready');
    setFocusOnOpen(true);
    if (
      newlyRegistered &&
      isWorkspaceRole(session.user.role) &&
      !externalAccount &&
      !continueFeedback &&
      !continueListing &&
      window.location.pathname === '/account' &&
      (window.location.search || window.location.hash)
    ) {
      window.history.replaceState(window.history.state, '', '/account');
    }
    announceFeedbackIdentityChange();
    window.dispatchEvent(
      new CustomEvent('raui-session-changed', {
        detail: { documentsAccepted: session.user.documentsAccepted },
      }),
    );
  }
  useEffect(() => {
    const epochRef = identityEpoch;
    const epoch = identityEpoch.current;
    if (gateChecksRegistration)
      return () => {
        epochRef.current++;
      };
    api<AccountUser>('v1/auth/me')
      .then((u) => {
        if (epoch !== identityEpoch.current) return;
        if (continueListing) rememberPublishIntent(u.id);
        if (!externalAccount) {
          const delivery = takeRegistrationDelivery(u.id);
          if (delivery) setEmailDelivery(delivery);
        }
        setUser(u);
        setSessionCheck('ready');
      })
      .catch((error: unknown) => {
        if (epoch === identityEpoch.current)
          setSessionCheck(sessionExpired(error) ? 'ready' : 'failed');
      });
    return () => {
      epochRef.current++;
    };
  }, [
    initialTab,
    initialIncoming,
    initialThread,
    deskPage,
    messagesOnly,
    externalAccount,
    sessionAttempt,
    continueListing,
    gateChecksRegistration,
  ]);
  function guestEntry(content: ReactNode) {
    const entry = compactEntry ? (
      <section className="raui-auth-surface" inert={pausedLogin}>
        {socialStatus === 'failed' && (
          <p role="alert">
            Не удалось войти через соцсеть. Попробуйте ещё раз или выберите
            другой способ.
          </p>
        )}
        {continueListing && sessionCheck === 'ready' && (
          <p className="registration-expectations">
            Вы начали размещение объявления. После входа или регистрации вы
            сможете продолжить в кабинете.
          </p>
        )}
        {content}
      </section>
    ) : (
      content
    );
    return renderEntry
      ? renderEntry(
          <>
            {pausedLogin && probeNotice}
            {entry}
          </>,
        )
      : entry;
  }
  const recoveryHref = '/account/forgot-password';
  function openPassword(value: string, registering = false) {
    setIdentifier(value);
    setRegister(registering);
    setLoginById(!registering && /^\d+$/.test(value));
    setPasswordVisible(false);
    setNotice('');
    setSignInMethod('password');
  }
  function changeSignInMethod(enteredPhone?: string) {
    if (identifierEntry && signInMethod === 'phone' && enteredPhone)
      openPassword(enteredPhone);
    else if (recoverAccess) setSignInMethod('recovery');
    else if (identifierEntry)
      setSignInMethod(signInMethod === 'phone' ? 'email' : 'phone');
    else setSignInMethod('password');
  }
  if (sessionCheck === 'checking' && !pendingProbe)
    return <p role="status">Проверяем аккаунт…</p>;
  if (sessionCheck === 'failed')
    return guestEntry(
      <>
        <p role="alert">Не удалось проверить аккаунт. Попробуйте ещё раз.</p>
        <Button
          onClick={() => {
            setSessionCheck('checking');
            setSessionAttempt((attempt) => attempt + 1);
          }}
        >
          Повторить проверку аккаунта
        </Button>
      </>,
    );
  if (user && externalAccount) return <p role="status">Открываем кабинет…</p>;
  if (feedbackUser) return <p role="status">Возвращаемся к предложению…</p>;
  if (!user && signInMethod === 'recovery')
    return guestEntry(
      <section className={compactEntry ? undefined : 'panel'}>
        <h1>Восстановить доступ</h1>
        <p>Выберите, как восстановить доступ к кабинету.</p>
        <div className="actions">
          {emailAvailable && (
            <Button
              className={compactEntry ? 'primary' : undefined}
              onClick={() => setSignInMethod('email')}
            >
              На почту
            </Button>
          )}
          {smsAvailable && (
            <Button
              className={
                compactEntry
                  ? emailAvailable
                    ? 'auth-secondary'
                    : 'primary'
                  : undefined
              }
              onClick={() => setSignInMethod('phone')}
            >
              На телефон
            </Button>
          )}
          {resetLinkAvailable && (
            <Link href="/account/forgot-password?mode=password">
              Получить ссылку на почту
            </Link>
          )}
          <Link href="/account">Вернуться ко входу</Link>
        </div>
      </section>,
    );
  if (!user && (signInMethod === 'phone' || signInMethod === 'email')) {
    const CodeSignIn =
      signInMethod === 'phone'
        ? PhoneSignIn<AccountUser>
        : EmailCodeSignIn<AccountUser>;
    return guestEntry(
      <CodeSignIn
        compactEntry={compactEntry}
        entryTitle={
          signInMethod === 'phone' && (!entryTitle || entryTitle === loginTitle)
            ? 'Вход по SMS'
            : entryTitle
        }
        {...(identifierEntry &&
          signInMethod === 'email' && {
            identifierOptions: {
              initialValue: identifier,
              emailAvailable,
              smsAvailable,
              recoveryHref,
              onPassword: openPassword,
              onRegister: (value: string) => openPassword(value, true),
            },
          })}
        recoveryMode={recoverAccess}
        onOther={changeSignInMethod}
        onSession={({
          user: next,
          csrfToken,
          verificationDelivery,
          newlyRegistered,
        }: {
          user: AccountUser;
          csrfToken: string;
          verificationDelivery?: 'accepted' | 'unavailable';
          newlyRegistered?: boolean;
        }) => {
          enterSession({ user: next, csrfToken }, newlyRegistered);
          setEmailDelivery(verificationDelivery);
          if (verificationDelivery === 'unavailable')
            setNotice(
              'Аккаунт создан. Запросите подтверждение почты повторно в профиле.',
            );
        }}
      />,
    );
  }
  if (!user && register && socialProfileLoading)
    return guestEntry(<p role="status">Загружаем подтверждённый профиль…</p>);
  if (!user)
    return guestEntry(
      <>
        <h1>
          {register
            ? 'Создать аккаунт'
            : identifierEntry
              ? 'Введите пароль'
              : 'Войти в аккаунт'}
        </h1>
        {identifierEntry && (
          <AuthEntryModes
            register={register}
            busy={passwordSubmitting || preview}
            onLogin={() => {
              if (register) {
                setRegister(false);
                setPasswordVisible(false);
                setNotice('');
                setSignInMethod('email');
              }
            }}
            onRegister={() => {
              if (!register) openPassword(identifier, true);
            }}
          />
        )}
        {register && (
          <p className="registration-expectations">
            После регистрации откроется личный кабинет. Перейдите по ссылке из
            письма, чтобы подтвердить почту. Для размещения объявления
            понадобится контактный номер.
          </p>
        )}
        {socialRegistration && (
          <>
            <SocialProfilePreview profile={socialProfile} />
            <p className="registration-expectations">
              Уже есть аккаунт РАУИ? Войдите в него, чтобы привязать профиль.
            </p>
            <Button
              type="button"
              className="auth-secondary"
              disabled={passwordSubmitting}
              onClick={() => {
                setRegister(false);
                setPasswordVisible(false);
                setNotice('');
                setSignInMethod(identifierEntry ? 'email' : 'password');
              }}
            >
              Войти в существующий аккаунт
            </Button>
          </>
        )}
        <form
          ref={restoreRegistration}
          method={gateChecksRegistration ? 'dialog' : 'post'}
          key={register ? 'register' : 'password'}
          className={compactEntry ? 'account-form' : 'account-form panel'}
          aria-busy={passwordSubmitting}
          onChange={(event) => {
            setNotice('');
            if (register)
              setSignupFieldsReady(
                signupFieldsValid(
                  new FormData(event.currentTarget),
                  signupMode,
                ),
              );
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (sessionCheck !== 'ready' || passwordRequestPending.current)
              return;
            const d = new FormData(e.currentTarget);
            if (
              register &&
              (!signupFieldsValid(d, signupMode) || !signupDocumentsAccepted(d))
            )
              return;
            const epoch = identityEpoch.current;
            passwordRequestPending.current = true;
            setPasswordVisible(false);
            setPasswordSubmitting(true);
            setNotice('');
            try {
              let delivery: 'accepted' | 'unavailable' | undefined;
              let registeredSession:
                { user: AccountUser; csrfToken: string } | undefined;
              if (register) {
                const familyName = String(d.get('familyName') ?? '').trim();
                const patronymic = String(d.get('patronymic') ?? '').trim();
                const created = await api<{
                  verificationDelivery?: 'accepted' | 'unavailable';
                  user?: AccountUser;
                  csrfToken?: string;
                }>(
                  socialRegistration
                    ? 'v1/auth/social/register'
                    : 'v1/auth/register',
                  'POST',
                  {
                    email: d.get('email'),
                    ...(!socialRegistration && { password: d.get('password') }),
                    displayName: d.get('name'),
                    ...(familyName && { familyName }),
                    ...(patronymic && { patronymic }),
                    role: d.get('role'),
                    acceptance: signupRegistrationAcceptance(d),
                  },
                );
                recordStatisticsGoal('registration_success');
                delivery = created.verificationDelivery;
                if (created.user && created.csrfToken)
                  registeredSession = {
                    user: created.user,
                    csrfToken: created.csrfToken,
                  };
                if (socialRegistration && !registeredSession)
                  throw new Error(
                    'Войдите через ту же соцсеть, чтобы открыть аккаунт.',
                  );
              }
              if (epoch !== identityEpoch.current) return;
              const result =
                registeredSession ??
                (await api<{
                  csrfToken: string;
                  user: AccountUser;
                }>('v1/auth/login', 'POST', {
                  ...(!register && phoneLogin
                    ? { phone: identifier }
                    : loginById && !register
                      ? { publicId: d.get('publicId') }
                      : { email: d.get('email') }),
                  password: d.get('password'),
                  transport: 'cookie',
                }));
              if (epoch !== identityEpoch.current) return;
              if (!register) recordStatisticsGoal('login_success');
              enterSession(result, register);
              setEmailDelivery(delivery);
              if (delivery === 'unavailable')
                setNotice(
                  'Аккаунт создан. Не удалось подтвердить отправку письма. Запросите письмо повторно в профиле.',
                );
            } catch (error) {
              if (epoch !== identityEpoch.current) return;
              if (socialRegistration && error instanceof ApiError) {
                if (error.status === 409) {
                  setNotice(
                    'Не удалось создать аккаунт. Если у вас уже есть аккаунт РАУИ, войдите в него и привяжите профиль.',
                  );
                  return;
                }
                if (error.status === 404) {
                  setNotice(
                    'Срок подтверждения профиля истёк. Выберите вход через соцсеть ещё раз.',
                  );
                  return;
                }
              }
              setNotice(
                !register && sessionExpired(error)
                  ? phoneLogin
                    ? 'Не удалось войти. Проверьте основной телефон и пароль.'
                    : loginById
                      ? 'Не удалось войти. Проверьте ID пользователя и пароль.'
                      : 'Не удалось войти. Проверьте адрес почты и пароль.'
                  : (error as Error).message,
              );
            } finally {
              passwordRequestPending.current = false;
              setPasswordSubmitting(false);
            }
          }}
        >
          {register ? (
            <RegistrationFields
              busy={passwordSubmitting}
              pendingSession={preview}
              onDocumentsReady={setSignupDocumentsReady}
              initialName={
                socialProfile?.givenName ??
                socialProfile?.displayName?.split(/\s+/u)[0]
              }
              initialFamilyName={socialProfile?.familyName?.slice(0, 60)}
              email={
                socialProfile?.suggestedEmail ??
                (identifier.includes('@') ? identifier : '')
              }
              mode={signupMode}
            />
          ) : identifierEntry ? (
            <>
              <p className="auth-identifier">{identifier}</p>
              <input
                type="hidden"
                name={loginById ? 'publicId' : phoneLogin ? 'phone' : 'email'}
                autoComplete="username"
                value={identifier}
              />
            </>
          ) : loginById ? (
            <label key="publicId">
              ID пользователя
              <input
                name="publicId"
                inputMode="numeric"
                autoComplete="username"
                pattern="[1-9][0-9]{0,18}"
                maxLength={19}
                readOnly={passwordSubmitting}
                required
              />
            </label>
          ) : (
            <label key="email">
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={
                  identifierEntry && identifier.includes('@')
                    ? identifier
                    : undefined
                }
                readOnly={passwordSubmitting}
                required
              />
            </label>
          )}
          {notice && (
            <p
              ref={focusPasswordNotice}
              tabIndex={-1}
              className="password-form-notice"
              id="password-form-notice"
              role="alert"
            >
              {notice}
              {!register && (
                <>
                  {' '}
                  <Link href="/support?write=1&topic=moderation">
                    Уточнить решение по регистрации
                  </Link>
                </>
              )}
            </p>
          )}
          {!register && (
            <div className="auth-password-group">
              <label htmlFor={passwordInputId}>Пароль</label>
              <div className="auth-password-control">
                <input
                  id={passwordInputId}
                  name="password"
                  type={passwordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus={identifierEntry}
                  maxLength={128}
                  aria-describedby={notice ? 'password-form-notice' : undefined}
                  readOnly={passwordSubmitting}
                  required
                />
                <Button
                  type="button"
                  aria-controls={passwordInputId}
                  aria-label={
                    passwordVisible ? 'Скрыть пароль' : 'Показать пароль'
                  }
                  disabled={passwordSubmitting}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => setPasswordVisible((visible) => !visible)}
                >
                  {passwordVisible ? 'Скрыть' : 'Показать'}
                </Button>
              </div>
            </div>
          )}
          {preview && probeNotice}
          <Button
            className={
              register
                ? `primary registration-submit ${authStyles.withProgress}`
                : 'primary'
            }
            type="submit"
            aria-busy={passwordSubmitting}
            disabled={
              preview ||
              passwordSubmitting ||
              (register && (!signupDocumentsReady || !signupFieldsReady))
            }
          >
            {register && passwordSubmitting && (
              <LoaderCircle
                className={authStyles.progressIcon}
                size={16}
                aria-hidden="true"
              />
            )}
            {register
              ? passwordSubmitting
                ? 'Регистрируем…'
                : 'Зарегистрироваться'
              : passwordSubmitting
                ? 'Проверяем данные…'
                : 'Войти'}
          </Button>
        </form>
        {!register && (
          <p>
            <Link
              className={compactEntry ? 'auth-secondary' : undefined}
              href={recoveryHref}
            >
              Забыли пароль?
            </Link>
          </p>
        )}
        {identifierEntry ? (
          !register && (
            <Button
              className="auth-secondary"
              disabled={passwordSubmitting}
              onClick={() => {
                setRegister(false);
                setPasswordVisible(false);
                setNotice('');
                setSignInMethod('email');
              }}
            >
              Назад
            </Button>
          )
        ) : (
          <>
            {!register && (
              <Button
                disabled={passwordSubmitting}
                onClick={() => {
                  setPasswordVisible(false);
                  setNotice('');
                  setLoginById(!loginById);
                }}
              >
                {loginById ? 'Войти по email' : 'Войти по ID'}
              </Button>
            )}
            <Button
              disabled={passwordSubmitting}
              onClick={() => {
                setPasswordVisible(false);
                setLoginById(false);
                setNotice('');
                setRegister(!register);
              }}
            >
              {register ? 'Уже есть аккаунт' : 'Регистрация'}
            </Button>
            {smsAvailable && (
              <Button
                disabled={passwordSubmitting}
                onClick={() => {
                  setNotice('');
                  setPasswordVisible(false);
                  setSignInMethod('phone');
                }}
              >
                Войти по SMS
              </Button>
            )}
            {emailAvailable && (
              <Button
                disabled={passwordSubmitting}
                onClick={() => {
                  setNotice('');
                  setPasswordVisible(false);
                  setSignInMethod('email');
                }}
              >
                Получить код на почту
              </Button>
            )}
          </>
        )}
      </>,
    );

  return (
    <AccountCabinet
      key={user.id}
      user={user}
      onProfileChange={setUser}
      onSessionEnd={(message) => {
        resetEntry();
        setUser(null);
        if (message) setNotice(message);
      }}
      newWorkspace={newRegistration && isWorkspaceRole(user.role)}
      initialNotice={notice}
      emailDelivery={emailDelivery}
      focusOnOpen={focusOnOpen}
      socialProfile={socialProfile}
      initialTab={initialTab}
      initialIncoming={initialIncoming}
      initialThread={initialThread}
      initialContacts={initialContacts}
      continueListing={continueListing}
      recoverAccess={recoverAccess}
      messagesOnly={messagesOnly}
      deskPage={deskPage}
      agentSection={agentSection}
      smsAvailable={smsAvailable}
      emailAvailable={emailAvailable}
      resetLinkAvailable={resetLinkAvailable}
    />
  );
}
