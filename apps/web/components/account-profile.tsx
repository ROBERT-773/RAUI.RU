'use client';
import { pendingContactStep } from '../lib/pending-contact-step';
import { Button } from '@raui/ui';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { api } from '../lib/client';
import { invalidPhoneInput, normalizePhoneInput } from '../lib/phone-input';
import { BadgeCheck } from 'lucide-react';
import {
  AccountSecurity,
  ContactCard,
  VerificationSuccess,
} from './account-security';
import AccountEmailOtp from './account-email-otp';
import security from './account-security.module.css';
import PhoneOtpForm from './phone-otp-form';
import PhoneSignIn from './phone-sign-in';
import AccountContactSettings from './account-contact-settings';
import EarlyParticipant from './early-participant';
import AccountEmailChange, {
  type PendingEmailChange,
} from './account-email-change';
import AccountPassword, { type PasswordChangeMode } from './account-password';
interface Profile {
  id: string;
  passwordChangeMode?: PasswordChangeMode | 'recovery-link';
  pendingEmailChange?: PendingEmailChange | null;
  email: string;
  phone: string | null;
  role: string;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  registrationPhoneRequired?: boolean;
  registrationAutoApproveEmail?: boolean;
  canChangeRole?: boolean;
  phone_sign_in_enrolled_at?: string | null;
  registration_approval_state: 'pending' | 'approved' | 'rejected';
  registration_approval_reason: string | null;
}
// A timestamp alone cannot identify a contact. Use the same rule after every refresh.
async function readProfile(): Promise<Profile> {
  const value = await api<Profile>('v1/auth/me');
  const email = value.email?.trim() || '';
  const phone = value.phone?.trim() || null;
  return {
    ...value,
    email,
    phone,
    email_verified_at: email ? value.email_verified_at : null,
    phone_verified_at: phone ? value.phone_verified_at : null,
    phone_sign_in_enrolled_at: phone
      ? (value.phone_sign_in_enrolled_at ?? null)
      : null,
  };
}

const roles: Record<string, string> = {
  buyer: 'Ищу недвижимость',
  owner: 'Собственник',
  agent: 'Агент',
  agency: 'Агентство',
  developer: 'Застройщик',
  admin: 'Администратор',
};
type ContactChannel = 'email' | 'phone';

function ContactCode({
  open,
  onToggle,
  disabled,
  onConfirm,
}: {
  open: boolean;
  onToggle: () => void;
  disabled: boolean;
  onConfirm: (token: string) => void;
}) {
  if (!open)
    return (
      <Button
        className="contact-code-toggle"
        onClick={onToggle}
        aria-expanded={false}
      >
        У меня есть код из сообщения
      </Button>
    );
  return (
    <form
      className="contact-action-row"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm(String(new FormData(event.currentTarget).get('token') ?? ''));
      }}
    >
      <label>
        Код из сообщения
        <input
          name="token"
          className="contact-token"
          minLength={43}
          maxLength={43}
          pattern={'[A-Za-z0-9_\\-]{43}'}
          required
          disabled={disabled}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <Button type="submit" disabled={disabled}>
        Подтвердить телефон
      </Button>
    </form>
  );
}

export default function AccountProfile({
  onRefresh,
  onSessionExpired,
  smsAvailable = false,
  emailAvailable = false,
  resetLinkAvailable = false,
  focusContacts = false,
  contactsOnly = false,
  emailDelivery,
  expectedContacts,
}: {
  onRefresh?: () => void;
  onSessionExpired?: () => void;
  smsAvailable?: boolean;
  emailAvailable?: boolean;
  resetLinkAvailable?: boolean;
  focusContacts?: boolean;
  contactsOnly?: boolean;
  emailDelivery?: 'accepted' | 'unavailable' | undefined;
  expectedContacts?: {
    id: string;
    email_verified_at?: string | null;
    phone_verified_at?: string | null;
  };
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const nextContact = useRef<HTMLHeadingElement>(null);
  const contactStep = profile ? pendingContactStep(profile) : null;
  const profileId = profile?.id;
  useLayoutEffect(() => {
    if (
      document.visibilityState === 'hidden' ||
      document.activeElement !== document.body
    )
      return;
    const target = window.location.hash.slice(1);
    if (target === 'additional-contact-phone') return;
    if (
      profileId &&
      ['verify-primary-phone', 'verify-email'].includes(target)
    ) {
      document.getElementById(target)?.focus();
      return;
    }
    if (focusContacts) nextContact.current?.focus();
  }, [focusContacts, profileId]);
  const [editingPhone, setEditingPhone] = useState(false);
  const [confirmed, setConfirmed] = useState<ContactChannel | null>(null);
  const [openCodes, setOpenCodes] = useState({ email: false, phone: false });
  const [emailRetryAt, setEmailRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const emailWait = Math.max(0, Math.ceil((emailRetryAt - now) / 1000));
  useEffect(() => {
    if (!emailRetryAt) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= emailRetryAt) setEmailRetryAt(0);
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [emailRetryAt]);

  const [feedbackChannel, setFeedbackChannel] = useState<ContactChannel | null>(
    null,
  );
  const [numericOtp, setNumericOtp] = useState<boolean | null>(null);
  const [legacyAvailable, setLegacyAvailable] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [enrollingSms, setEnrollingSms] = useState(false);
  const expiredNotified = useRef(false);
  const expectedAtMount = useRef(expectedContacts);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const generation = useRef(0),
    lock = useRef(false),
    refreshCallback = useRef(onRefresh),
    expiredCallback = useRef(onSessionExpired);
  useEffect(() => {
    refreshCallback.current = onRefresh;
    expiredCallback.current = onSessionExpired;
  }, [onRefresh, onSessionExpired]);
  const expireSession = useCallback(() => {
    if (!expiredNotified.current) {
      expiredNotified.current = true;
      expiredCallback.current?.();
    }
  }, []);
  useEffect(() => {
    const epoch = generation;
    const current = ++epoch.current;
    readProfile()
      .then((value) => {
        if (current !== generation.current) return;
        const expected = expectedAtMount.current;
        if (expected && value.id !== expected.id) {
          expireSession();
          return;
        }
        setProfile(value);
        if (
          expected &&
          (Boolean(value.email_verified_at) !==
            Boolean(expected.email_verified_at) ||
            Boolean(value.phone_verified_at) !==
              Boolean(expected.phone_verified_at))
        ) {
          refreshCallback.current?.();
        }
      })
      .catch((e) => {
        if (current === generation.current) {
          setError((e as Error).message);
          if (e instanceof Error && 'status' in e && e.status === 401)
            expireSession();
        }
      })
      .finally(() => {
        if (current === generation.current) setLoading(false);
      });
    api<{
      numericOtp: { available: boolean };
      legacyToken?: { available: boolean };
    }>('v1/auth/verification/phone/capabilities')
      .then((value) => {
        if (current === generation.current) {
          setNumericOtp(value?.numericOtp?.available === true);
          setLegacyAvailable(value?.legacyToken?.available !== false);
        }
      })
      .catch((e) => {
        if (current !== generation.current) return;
        setNumericOtp(false);
        if (e instanceof Error && 'status' in e && e.status === 401)
          expireSession();
      });
    return () => {
      epoch.current++;
    };
  }, [expireSession]);
  const waitingEmail =
    profile && !profile.email_verified_at ? profile.email : null;
  const waitingPhone = Boolean(profile && !profile.phone_verified_at);
  const pendingChangeId = profile?.pendingEmailChange?.id;
  useEffect(() => {
    if (!waitingEmail && !pendingChangeId && !waitingPhone) return;
    let active = true;
    let checking = false;
    const refresh = async () => {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const value = await readProfile();
        if (!active) return;
        if (value.id !== profileId) {
          expireSession();
          return;
        }
        if (
          (waitingEmail && value.email_verified_at) ||
          (waitingPhone && value.phone_verified_at) ||
          (pendingChangeId && value.pendingEmailChange?.id !== pendingChangeId)
        ) {
          setProfile(value);
          setOpenCodes((previous) => ({ ...previous, email: false }));
          refreshCallback.current?.();
        }
      } catch (e) {
        if (active && e instanceof Error && 'status' in e && e.status === 401)
          expireSession();
      } finally {
        checking = false;
      }
    };
    const channel =
      typeof window.BroadcastChannel === 'function'
        ? new BroadcastChannel('raui-contact-verification')
        : null;
    if (channel)
      channel.onmessage = (event) => {
        if (event.data === 'email') void refresh();
      };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = contactsOnly
      ? window.setInterval(refresh, 15_000)
      : undefined;
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
      channel?.close();
    };
  }, [
    profileId,
    waitingEmail,
    waitingPhone,
    pendingChangeId,
    expireSession,
    contactsOnly,
  ]);
  async function action(
    path?: string,
    body?: unknown,
    confirm = false,
    fromOtp = false,
    proof?: ContactChannel,
  ) {
    if (
      lock.current ||
      (otpBusy && !fromOtp) ||
      (path === 'v1/auth/verification/email' && Date.now() < emailRetryAt)
    )
      return;
    const channel: ContactChannel | null =
      proof ??
      (fromOtp || path?.startsWith('v1/auth/verification/phone')
        ? 'phone'
        : path?.startsWith('v1/auth/verification/email')
          ? 'email'
          : null);
    setFeedbackChannel(channel);
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = generation.current;
    try {
      if (path) await api(path, 'POST', body);
      if (current !== generation.current) return;
      if (!path || confirm || path === 'v1/auth/role') {
        const value = await readProfile();
        if (current !== generation.current) return;
        if (profile && value.id !== profile.id) {
          expireSession();
          return;
        }
        setProfile(value);
        refreshCallback.current?.();
        const verifiedContact =
          channel === 'email'
            ? value.email_verified_at
            : value.phone_verified_at;
        if (confirm && verifiedContact && channel) {
          setOpenCodes((v) => ({ ...v, [channel]: false }));
          if (!contactsOnly) {
            setFeedbackChannel(null);
            if (proof) setConfirmed(proof);
          }
        }
        setNotice(
          !confirm
            ? path === 'v1/auth/role'
              ? 'Тип кабинета сохранён.'
              : 'Профиль обновлён.'
            : verifiedContact
              ? 'Контакт подтверждён.'
              : 'Запрос обработан. Проверьте статус контакта в профиле.',
        );
      } else if (path === 'v1/auth/password-reset') {
        setNotice(
          'Проверьте почту. Откройте письмо для смены пароля и задайте новый пароль по ссылке.',
        );
      } else if (channel) {
        if (channel === 'email') {
          const time = Date.now();
          setNow(time);
          setEmailRetryAt(time + 60_000);
        }
        setOpenCodes((v) => ({ ...v, [channel]: true }));
        setNotice(
          channel === 'email'
            ? 'Откройте последнее письмо РАУИ. Ссылка действует 24 часа. Если письма нет, проверьте папку «Спам».'
            : 'Запрос принят. Дождитесь сообщения.',
        );
      }
    } catch (e) {
      if (current === generation.current) {
        const unavailable =
          e instanceof Error && 'status' in e && e.status === 503;
        setError(
          unavailable && channel && !confirm
            ? channel === 'email'
              ? 'Отправка писем временно недоступна. Попробуйте позже.'
              : 'Отправка СМС временно недоступна. Попробуйте позже.'
            : (e as Error).message,
        );
        if (e instanceof Error && 'status' in e && e.status === 401)
          expireSession();
      }
    } finally {
      if (current === generation.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  function phoneProof() {
    const channel = 'phone';
    return (
      <ContactCode
        open={openCodes[channel]}
        disabled={busy || otpBusy}
        onToggle={() =>
          setOpenCodes((value) => ({ ...value, [channel]: true }))
        }
        onConfirm={(token) =>
          void action(
            'v1/auth/verification/' + channel + '/confirm',
            { token },
            true,
          )
        }
      />
    );
  }
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </>
  );
  const emailLink = profile &&
    !!profile.email &&
    !profile.email_verified_at &&
    !profile.pendingEmailChange && (
      <>
        <Button
          disabled={busy || otpBusy || emailWait > 0}
          onClick={() => void action('v1/auth/verification/email')}
        >
          {openCodes.email || contactsOnly
            ? 'Отправить ссылку повторно'
            : 'Подтвердить email'}
        </Button>
        {emailWait > 0 &&
          !profile.email_verified_at &&
          !profile.pendingEmailChange && (
            <p role="timer">Повторная отправка через {emailWait} с.</p>
          )}

        {feedbackChannel === 'email' && feedback}
      </>
    );
  return (
    <section
      className={contactsOnly ? 'panel' : security.profile}
      aria-label="Профиль и подтверждение контактов"
    >
      <h2>{contactsOnly ? 'Подтвердите контакты' : 'Настройки аккаунта'}</h2>
      {loading && <p role="status">Загружаем профиль…</p>}
      {profile && (
        <>
          {!contactsOnly && (
            <>
              {profile.canChangeRole ? (
                <form
                  className="actions"
                  key={profile.id + profile.role}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const role = new FormData(event.currentTarget).get('role');
                    void action('v1/auth/role', {
                      expectedUserId: profile.id,
                      previousRole: profile.role,
                      role,
                    });
                  }}
                >
                  <label>
                    Тип кабинета
                    <select
                      name="role"
                      defaultValue={profile.role}
                      disabled={busy}
                    >
                      {Object.entries(roles)
                        .filter(([key]) => key !== 'admin')
                        .map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <Button type="submit" disabled={busy}>
                    Сохранить роль
                  </Button>
                </form>
              ) : (
                <p className={security.role}>
                  Роль: {roles[profile.role] ?? profile.role}
                </p>
              )}
              {profile.registration_approval_state === 'approved' && (
                <EarlyParticipant
                  key={[
                    profile.id,
                    profile.email_verified_at,
                    profile.phone_verified_at,
                  ].join('/')}
                />
              )}
              {profile.role === 'buyer' && (
                <p>
                  Сохраняйте интересные объекты, сравнивайте объявления и пишите
                  продавцам. Ваши избранное и сохранённые поиски доступны в
                  аккаунте.
                </p>
              )}
              <p
                className={security.approval}
                data-state={profile.registration_approval_state}
              >
                {profile.registration_approval_state === 'approved' && (
                  <BadgeCheck aria-hidden size={16} />
                )}
                {profile.registration_approval_state === 'pending'
                  ? profile.registrationAutoApproveEmail
                    ? 'Подтвердите почту для одобрения регистрации'
                    : 'Ожидает одобрения сотрудника'
                  : profile.registration_approval_state === 'rejected'
                    ? 'Регистрация отклонена'
                    : 'Регистрация одобрена'}
              </p>
              {profile.registration_approval_reason && (
                <p>{profile.registration_approval_reason}</p>
              )}
              {profile.registration_approval_state === 'pending' && (
                <p>
                  {profile.registrationAutoApproveEmail
                    ? 'После подтверждения почты регистрация будет одобрена автоматически.'
                    : contactStep
                      ? contactStep + ' Затем сотрудник проверит заявку.'
                      : profile.registrationPhoneRequired === false
                        ? 'Почта подтверждена. Заявка ожидает одобрения сотрудника.'
                        : 'Контакты подтверждены. Заявка ожидает одобрения сотрудника.'}
                </p>
              )}
            </>
          )}
          {contactsOnly && (
            <p role="status">
              {Number(Boolean(profile.email_verified_at)) +
                Number(Boolean(profile.phone_verified_at))}{' '}
              из 2 контактов подтверждено.{' '}
              {!profile.email && !profile.pendingEmailChange
                ? 'Укажите адрес почты для подтверждения.'
                : !profile.email_verified_at
                  ? 'Сначала подтвердите почту по ссылке из письма.'
                  : !profile.phone_verified_at
                    ? 'Теперь подтвердите телефон по СМС.'
                    : 'Оба контакта подтверждены.'}
            </p>
          )}

          <div
            className={contactsOnly ? 'profile-contacts' : security.contacts}
          >
            <ContactCard
              inline={contactsOnly}
              channel="email"
              value={profile.email}
              key={'email-' + profile.email + '-' + profile.email_verified_at}
              verified={profile.email_verified_at}
              headingRef={!profile.email_verified_at ? nextContact : undefined}
              pending={!!profile.pendingEmailChange}
              busy={busy || otpBusy}
              canEdit={
                profile.passwordChangeMode === 'current-password' ||
                profile.passwordChangeMode === 'recent-code'
              }
            >
              {contactsOnly
                ? emailLink
                : !!profile.email &&
                  !profile.email_verified_at &&
                  !profile.pendingEmailChange && (
                    <AccountEmailOtp
                      id={profile.id}
                      email={profile.email}
                      fallback={emailLink}
                      expired={expireSession}
                      confirmed={() =>
                        action(undefined, undefined, true, false, 'email')
                      }
                    />
                  )}
              {contactsOnly &&
                !!profile.email &&
                !profile.email_verified_at &&
                !profile.pendingEmailChange &&
                !openCodes.email && (
                  <p>
                    {emailDelivery === 'unavailable'
                      ? 'Письмо не отправлено. Запросите ссылку повторно.'
                      : emailDelivery === 'accepted'
                        ? 'Письмо отправлено. Откройте письмо РАУИ и нажмите ссылку. Если письма нет, проверьте папку «Спам».'
                        : 'Откройте последнее письмо РАУИ. Если письма нет во входящих и в папке «Спам», запросите ссылку повторно.'}
                  </p>
                )}

              {(profile.passwordChangeMode === 'recent-code' ||
                profile.passwordChangeMode === 'current-password') &&
                (!contactsOnly || !profile.email_verified_at) && (
                  <AccountEmailChange
                    key={profile.id}
                    autoEdit={
                      !contactsOnly &&
                      (!!profile.email_verified_at || !profile.email) &&
                      !profile.pendingEmailChange
                    }
                    userId={profile.id}
                    email={profile.email}
                    correcting={!profile.email_verified_at}
                    mode={profile.passwordChangeMode}
                    pending={profile.pendingEmailChange ?? null}
                    phone={
                      smsAvailable &&
                      profile.phone_sign_in_enrolled_at &&
                      profile.phone_verified_at
                        ? (profile.phone ?? undefined)
                        : undefined
                    }
                    onSessionExpired={expireSession}
                    onPending={(change) =>
                      setProfile((current) =>
                        current?.id === profile.id
                          ? { ...current, pendingEmailChange: change }
                          : current,
                      )
                    }
                  />
                )}
            </ContactCard>
            <ContactCard
              inline={contactsOnly}
              channel="phone"
              onOpen={setEditingPhone}
              value={profile.phone}
              key={'phone-' + profile.phone_verified_at + '-' + profile.phone}
              verified={profile.phone_verified_at}
              headingRef={
                profile.email_verified_at && !profile.phone_verified_at
                  ? nextContact
                  : undefined
              }
              busy={busy || otpBusy}
              secondary={
                <>
                  {!contactsOnly &&
                    smsAvailable &&
                    profile.phone_verified_at &&
                    profile.phone &&
                    profile.role !== 'admin' &&
                    (profile.phone_sign_in_enrolled_at ? (
                      <p>Вход по SMS подключён</p>
                    ) : enrollingSms ? (
                      <PhoneSignIn
                        key={profile.phone}
                        enrollmentPhone={profile.phone}
                        onOther={() => setEnrollingSms(false)}
                        onEnrolled={() => {
                          setEnrollingSms(false);
                          void action();
                        }}
                      />
                    ) : (
                      <Button onClick={() => setEnrollingSms(true)}>
                        Подключить вход по SMS
                      </Button>
                    ))}
                </>
              }
            >
              {(!profile.phone_verified_at || !contactsOnly) &&
                (numericOtp === null ? (
                  <p role="status">Проверяем способы подтверждения телефона…</p>
                ) : numericOtp ? (
                  <PhoneOtpForm
                    compact={!contactsOnly}
                    initialPhone={
                      editingPhone || profile.phone_verified_at
                        ? '+7'
                        : (profile.phone ?? '+7')
                    }
                    disabled={busy}
                    onBusy={setOtpBusy}
                    onSessionExpired={expireSession}
                    onConfirmed={() =>
                      action(undefined, undefined, true, true, 'phone')
                    }
                  />
                ) : !legacyAvailable ? (
                  <>
                    <div className="contact-action-row">
                      <label>
                        Номер телефона
                        <input
                          type="tel"
                          autoComplete="tel"
                          defaultValue={
                            editingPhone || profile.phone_verified_at
                              ? '+7'
                              : (profile.phone ?? '+7')
                          }
                          disabled
                        />
                      </label>
                      <Button disabled>Отправить код</Button>
                    </div>
                    <p>Подтверждение телефона временно недоступно.</p>
                  </>
                ) : (
                  <>
                    <form
                      className="contact-action-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const phone = normalizePhoneInput(
                          String(
                            new FormData(event.currentTarget).get('phone') ??
                              '',
                          ),
                        );
                        if (!phone) {
                          setFeedbackChannel('phone');
                          setNotice('');
                          setError(invalidPhoneInput);
                          return;
                        }
                        void action('v1/auth/verification/phone', { phone });
                      }}
                    >
                      <label>
                        Номер телефона
                        <input
                          name="phone"
                          type="tel"
                          autoComplete="tel"
                          defaultValue={
                            editingPhone || profile.phone_verified_at
                              ? '+7'
                              : (profile.phone ?? '+7')
                          }
                          onChange={() => {
                            if (openCodes.phone)
                              setOpenCodes((current) => ({
                                ...current,
                                phone: false,
                              }));
                          }}
                          required
                          disabled={busy || otpBusy}
                        />
                      </label>
                      <Button type="submit" disabled={busy || otpBusy}>
                        {openCodes.phone
                          ? 'Отправить код повторно'
                          : 'Отправить код'}
                      </Button>
                    </form>
                    {phoneProof()}
                  </>
                ))}
              {feedbackChannel === 'phone' && feedback}
            </ContactCard>
          </div>
          {confirmed && (
            <VerificationSuccess
              channel={confirmed}
              close={() => {
                setConfirmed(null);
                setNotice('');
              }}
            />
          )}
          {!contactsOnly && (
            <AccountSecurity
              key={profile.id}
              onSessionExpired={expireSession}
            />
          )}
          {!contactsOnly && (
            <>
              <div className={security.password}>
                {profile.passwordChangeMode === 'current-password' ||
                profile.passwordChangeMode === 'recent-code' ? (
                  <AccountPassword
                    key={profile.id}
                    userId={profile.id}
                    mode={profile.passwordChangeMode}
                    email={
                      emailAvailable && profile.email_verified_at
                        ? profile.email
                        : undefined
                    }
                    phone={
                      smsAvailable &&
                      profile.phone_verified_at &&
                      profile.phone_sign_in_enrolled_at
                        ? (profile.phone ?? undefined)
                        : undefined
                    }
                    onSessionExpired={expireSession}
                  />
                ) : (
                  profile.email_verified_at && (
                    <>
                      <h3>Пароль</h3>
                      {resetLinkAvailable ? (
                        <>
                          <p>
                            Для установки или смены пароля запросите письмо на{' '}
                            {profile.email}.
                          </p>
                          <Button
                            disabled={busy || otpBusy}
                            onClick={() =>
                              void action('v1/auth/password-reset', {
                                email: profile.email,
                              })
                            }
                          >
                            Установить или сменить пароль
                          </Button>
                        </>
                      ) : (
                        <p>
                          Отправка ссылки для смены пароля временно недоступна.
                        </p>
                      )}
                    </>
                  )
                )}
              </div>
              {profile.registration_approval_state === 'approved' &&
                profile.email_verified_at &&
                ['owner', 'agent', 'agency', 'developer', 'admin'].includes(
                  profile.role,
                ) && (
                  <AccountContactSettings
                    onPrimaryConfirmed={() =>
                      action(undefined, undefined, true, true)
                    }
                    focusOnMount={focusContacts}
                    key={profile.email + '-' + profile.phone}
                    onSessionExpired={expireSession}
                  />
                )}
            </>
          )}
        </>
      )}
      {(!contactsOnly || !profile) && (
        <Button
          disabled={busy || otpBusy || loading}
          onClick={() => void action()}
        >
          Обновить профиль
        </Button>
      )}

      {feedbackChannel === null && feedback}
    </section>
  );
}
