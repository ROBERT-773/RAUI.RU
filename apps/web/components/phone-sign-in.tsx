'use client';
import { recordStatisticsGoal } from '../lib/metrika';
import { Button } from '@raui/ui';
import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../lib/client';
import {
  displayLoginIdentifier,
  editLoginIdentifier,
  editPhoneInput,
  invalidSmsPhoneInput,
  normalizePhoneInput,
  normalizeSmsPhoneInput,
} from '../lib/phone-input';
import { phoneCodeHint } from '../lib/phone-code-hint';
import {
  pollSmsDelivery,
  smsDeliveryFailure,
  type SmsDeliveryReceipt,
} from '../lib/sms-delivery';
import {
  readPendingSignInSms,
  signInBrowserKey,
  writePendingSignInSms,
  type SmsChallenge,
} from '../lib/pending-sign-in-sms';
import { CodeDialog } from './sign-in-code-dialog';
import AuthEntryModes from './auth-entry-modes';
import RegistrationFields, { signupFieldsValid } from './registration-fields';
import {
  signupDocumentsAccepted,
  signupRegistrationAcceptance,
} from './registration-documents';
import authStyles from './auth-dialog.module.css';

type Challenge = SmsChallenge;
type LimitReason = ApiError['limitReason'];

function smsLimitText(reason: LimitReason) {
  if (reason === 'verification') return 'Слишком много попыток ввода кода.';
  if (reason === 'daily') return 'Достигнут суточный лимит SMS-кодов.';
  if (reason === 'hourly') return 'Достигнут часовой лимит SMS-кодов.';
  return 'Код уже запрашивали недавно.';
}

function formatNextCode(at: number, reason: LimitReason) {
  const date = new Date(at);
  return reason === 'daily'
    ? date.toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      })
    : date.toLocaleTimeString('ru-RU');
}

type Verification<T> =
  | { kind: 'session'; user: T; csrfToken: string }
  | { kind: 'signup'; signupToken: string };

const codeDeliveryUnavailable =
  'Сейчас не удалось отправить код. Попробуйте позже.';
interface Session<T> {
  user: T;
  csrfToken: string;
  newlyRegistered?: boolean;
  verificationDelivery?: 'accepted' | 'unavailable';
}

type PhoneSignInProps<T> = {
  onOther: (enteredPhone?: string) => void;
  recoveryMode?: boolean;
  compactEntry?: boolean;
  entryTitle?: string | undefined;
  hideOtherOption?: boolean;
  onCodeStepChange?: (active: boolean) => void;
} & (
  | { enrollmentPhone: string; onEnrolled: () => void; onSession?: never }
  | {
      enrollmentPhone?: never;
      fixedDestination?: string | undefined;
      onEnrolled?: never;
      onSession: (session: Session<T>) => void;
    }
);

type Operation = 'request' | 'resend' | 'confirm' | 'register' | 'enroll';
export type SessionSignInProps<T> = Extract<
  PhoneSignInProps<T>,
  { onSession: unknown }
>;
export type EmailCodeSignInProps<T> = SessionSignInProps<T> & {
  identifierOptions?: {
    initialValue: string;
    emailAvailable: boolean;
    smsAvailable: boolean;
    recoveryHref: string;
    onPassword: (value: string) => void;
    onRegister: (value: string) => void;
  };
};

export default function PhoneSignIn<T>(props: PhoneSignInProps<T>) {
  return <SignInByCode {...props} channel="phone" />;
}

export function SignInByCode<T>(
  props:
    | (PhoneSignInProps<T> & { channel: 'phone' })
    | (EmailCodeSignInProps<T> & { channel: 'email' }),
) {
  const email = props.channel === 'email';
  const identifier = email ? props.identifierOptions : undefined;
  const path = email ? 'v1/auth/email-sign-in' : 'v1/auth/phone-sign-in';
  const resumeSms =
    !email &&
    !props.enrollmentPhone &&
    !props.recoveryMode &&
    !('fixedDestination' in props && props.fixedDestination);
  const [initialSms] = useState(() =>
    resumeSms ? readPendingSignInSms() : null,
  );
  const [destination, setDestination] = useState(
    ('fixedDestination' in props ? props.fixedDestination : undefined) ??
      identifier?.initialValue ??
      initialSms?.phone ??
      (email ? '' : (props.enrollmentPhone ?? '+7')),
  );
  const normalized = email
    ? destination.trim().toLowerCase()
    : normalizeSmsPhoneInput(destination);
  const [retryWindows, setRetryWindows] = useState<
    ReadonlyMap<string, { until: number; limitReason: LimitReason }>
  >(() => new Map());
  const retryWindow = normalized ? retryWindows.get(normalized) : undefined;
  const retryUntil = retryWindow?.until;
  const [passwordChosen, setPasswordChosen] = useState(Boolean(identifier));
  const prefixIdentifier = Boolean(identifier && passwordChosen);
  const visibleDestination = prefixIdentifier
    ? displayLoginIdentifier(destination)
    : destination;
  const passwordPhone = identifier
    ? normalizePhoneInput(visibleDestination.trim())
    : null;
  const [challenge, setChallenge] = useState<Challenge | null>(
    initialSms?.challenge ?? null,
  );
  const [resumeOffer, setResumeOffer] = useState<{
    phone: string;
    until: number;
  } | null>(null);
  const [signupToken, setSignupToken] = useState('');
  const [emailSignupCode, setEmailSignupCode] = useState('');
  const signupMode = emailSignupCode ? 'email-code' : 'password';
  const [signupDocumentsReady, setSignupDocumentsReady] = useState(false);
  const [signupFieldsReady, setSignupFieldsReady] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [failedAction, setFailedAction] = useState<Operation | null>(null);
  const [uncertainResend, setUncertainResend] = useState(false);
  const lock = useRef<Operation | null>(null);
  const epoch = useRef(0);
  const destinationField = useRef<HTMLInputElement>(null);
  const requestFailure = useRef<HTMLParagraphElement>(null);
  const defaultPhonePrefix = useRef(true);
  const phoneHintId = useId();
  const showPhoneHint =
    props.compactEntry &&
    !email &&
    !challenge &&
    !signupToken &&
    destination.startsWith('+7') &&
    !props.enrollmentPhone &&
    !('fixedDestination' in props && props.fixedDestination);
  const focusPhone = useRef(false);
  const busy = operation !== null;
  useEffect(() => {
    if (
      failedAction === 'request' &&
      !busy &&
      (error || retryUntil) &&
      document.activeElement === document.body
    ) {
      requestFailure.current?.focus();
    }
  }, [busy, failedAction, error, retryUntil]);
  const committed =
    operation === 'confirm' ||
    operation === 'enroll' ||
    operation === 'register';
  const browser = useRef(initialSms?.browserKey ?? '');
  const lastSend = useRef<{
    destination: string;
    replaces: string | null;
    key: string;
  } | null>(
    initialSms
      ? {
          destination: initialSms.phone,
          replaces: null,
          key: initialSms.requestKey,
        }
      : null,
  );
  useEffect(() => {
    if (!resumeOffer) return;
    const timer = window.setTimeout(
      () => setResumeOffer(null),
      Math.max(0, resumeOffer.until - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [resumeOffer]);

  useEffect(() => {
    if (!normalized || !retryUntil) return;
    const expire = () => {
      if (Date.now() < retryUntil) return;
      setRetryWindows((previous) => {
        if (previous.get(normalized)?.until !== retryUntil) return previous;
        const next = new Map(previous);
        next.delete(normalized);
        return next;
      });
    };
    const timer = window.setTimeout(
      expire,
      Math.max(0, retryUntil - Date.now()),
    );
    window.addEventListener('focus', expire);
    document.addEventListener('visibilitychange', expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', expire);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [normalized, retryUntil]);

  useEffect(() => {
    const generation = epoch;
    return () => {
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (!signupToken && focusPhone.current && !challenge) {
      focusPhone.current = false;
      destinationField.current?.focus();
    }
  }, [signupToken, challenge]);
  const tracksSms = !email && !props.recoveryMode;
  useEffect(() => {
    if (
      !tracksSms ||
      !normalized ||
      !browser.current ||
      challenge?.deliveryStatus !== true ||
      challenge.delivery !== 'unknown'
    )
      return;
    const { challengeId } = challenge;
    const proof = {
      challengeId,
      browserKey: browser.current,
      phone: normalized,
    };
    return pollSmsDelivery(
      () =>
        api<SmsDeliveryReceipt>(
          'v1/auth/phone-sign-in/delivery',
          'POST',
          proof,
        ),
      (receipt) => {
        setChallenge((previous) =>
          previous?.challengeId === challengeId
            ? { ...previous, ...receipt }
            : previous,
        );
        if (!resumeSms) return;
        const saved = readPendingSignInSms();
        if (saved?.challenge?.challengeId === challengeId)
          writePendingSignInSms(
            receipt.delivery === 'unavailable'
              ? null
              : { ...saved, challenge: { ...saved.challenge, ...receipt } },
          );
      },
    );
  }, [challenge, normalized, resumeSms, tracksSms]);
  function resetChallenge(returnFocus = false) {
    if (lock.current && lock.current !== 'request' && lock.current !== 'resend')
      return;
    epoch.current++;
    lock.current = null;
    setOperation(null);
    focusPhone.current = returnFocus;
    if (
      resumeSms &&
      challenge &&
      challenge.delivery !== 'unavailable' &&
      normalized &&
      Date.parse(challenge.expiresAt) > Date.now()
    )
      setResumeOffer({
        phone: normalized,
        until: Date.parse(challenge.expiresAt),
      });
    setChallenge(null);
    setSignupToken('');
    setEmailSignupCode('');
    setNotice('');
    setError('');
    setFailedAction(null);
    setUncertainResend(false);
    if (props.enrollmentPhone || signupToken || emailSignupCode)
      lastSend.current = null;
  }

  async function execute(action: Operation, form?: FormData, code?: string) {
    if (lock.current) return;
    if (!normalized) {
      setError(
        email ? 'Введите адрес электронной почты.' : invalidSmsPhoneInput,
      );
      return;
    }
    if (action === 'request' && retryUntil && Date.now() < retryUntil) return;
    if (
      action === 'resend' &&
      (!challenge ||
        !Number.isFinite(Date.parse(challenge.resendAfter)) ||
        Date.parse(challenge.resendAfter) > Date.now())
    )
      return;
    const request = ++epoch.current;
    lock.current = action;
    setOperation(action);
    setError('');
    setFailedAction(null);
    try {
      browser.current ||= signInBrowserKey();
      const proof = email
        ? { email: normalized, browserKey: browser.current }
        : { phone: normalized, browserKey: browser.current };
      if (action === 'enroll' && challenge && props.onEnrolled && form) {
        await api(path + '/enroll', 'POST', {
          ...proof,
          challengeId: challenge.challengeId,
          code: form.get('code'),
          password: form.get('password'),
        });
        if (request === epoch.current) props.onEnrolled();
      } else if (
        action === 'register' &&
        signupToken &&
        props.onSession &&
        form
      ) {
        const session = await api<Session<T>>(path + '/register', 'POST', {
          ...proof,
          signupToken,
          email: form.get('email'),
          password: form.get('password'),
          displayName: form.get('name'),
          ...(String(form.get('familyName') ?? '').trim() && {
            familyName: String(form.get('familyName')).trim(),
          }),
          ...(String(form.get('patronymic') ?? '').trim() && {
            patronymic: String(form.get('patronymic')).trim(),
          }),
          role: form.get('role'),
          acceptance: signupRegistrationAcceptance(form),
        });
        if (request === epoch.current) {
          recordStatisticsGoal('registration_success');
          props.onSession({ ...session, newlyRegistered: true });
        }
      } else if (action === 'confirm' && challenge && props.onSession && code) {
        const confirmation = {
          ...proof,
          challengeId: challenge.challengeId,
          code,
        };
        if (email) {
          const session = await api<Session<T>>(path + '/confirm', 'POST', {
            ...confirmation,
            ...(emailSignupCode && form
              ? {
                  acceptance: signupRegistrationAcceptance(form),
                  displayName: form.get('name'),
                  registrationRole: form.get('role'),
                }
              : {}),
            ...(props.recoveryMode ? { existingOnly: true } : {}),
          });
          if (request !== epoch.current) return;
          setChallenge(null);
          setEmailSignupCode('');
          recordStatisticsGoal(
            emailSignupCode && form ? 'registration_success' : 'login_success',
          );
          props.onSession(
            emailSignupCode && form
              ? { ...session, newlyRegistered: true }
              : session,
          );
          return;
        }
        const result = await api<Verification<T>>(
          path + '/confirm',
          'POST',
          confirmation,
        );
        if (
          resumeSms &&
          readPendingSignInSms()?.challenge?.challengeId ===
            challenge.challengeId
        )
          writePendingSignInSms(null);
        if (request !== epoch.current) return;
        setChallenge(null);
        if (result.kind === 'session') {
          recordStatisticsGoal('login_success');
          props.onSession(result);
        } else if (props.recoveryMode) {
          focusPhone.current = true;
          lastSend.current = null;
          setError(
            'Восстановить доступ не удалось. Проверьте номер или выберите другой способ входа.',
          );
        } else {
          setSignupToken(result.signupToken);
          setNotice('Телефон подтверждён. Заполните профиль.');
        }
      } else if (action === 'request' || action === 'resend') {
        const saved = resumeSms ? readPendingSignInSms() : null;
        if (action === 'request' && saved?.phone === normalized) {
          browser.current = saved.browserKey;
          proof.browserKey = saved.browserKey;
          lastSend.current = {
            destination: normalized,
            replaces: null,
            key: saved.requestKey,
          };
          if (saved.challenge) {
            setDestination(normalized);
            setChallenge(saved.challenge);
            return;
          }
        }
        // Replaying a lost HTTP response must reuse the same key. Only an
        // explicit resend for an acknowledged challenge starts another send.
        if (
          !lastSend.current ||
          lastSend.current.destination !== normalized ||
          (action === 'resend' &&
            lastSend.current.replaces !== challenge!.challengeId)
        ) {
          lastSend.current = {
            destination: normalized,
            replaces: action === 'resend' ? challenge!.challengeId : null,
            key: crypto.randomUUID(),
          };
        }
        setDestination(normalized);
        const requestKey = lastSend.current.key;
        const pending = {
          phone: normalized,
          browserKey: browser.current,
          requestKey,
          until: Date.now() + 600000,
        };
        if (resumeSms) writePendingSignInSms(pending);
        const result = await api<Challenge>(path, 'POST', proof, {
          idempotencyKey: requestKey,
        });
        if (resumeSms && readPendingSignInSms()?.requestKey === requestKey) {
          writePendingSignInSms(
            result.delivery === 'unavailable'
              ? null
              : {
                  ...pending,
                  until: Date.parse(result.expiresAt),
                  challenge: result,
                },
          );
        }
        if (request !== epoch.current) return;
        setUncertainResend(false);
        if (result.delivery === 'unavailable') {
          lastSend.current = null;
          if (action === 'resend' && challenge)
            setChallenge({ ...challenge, resendAfter: result.resendAfter });
          setError(
            smsDeliveryFailure(
              tracksSms ? result.deliveryError : undefined,
              codeDeliveryUnavailable,
            ),
          );
        } else {
          setChallenge(result);
          if (props.onEnrolled) setNotice(phoneCodeHint);
        }
      }
    } catch (failure) {
      if (request !== epoch.current) return;
      if (
        email &&
        action === 'confirm' &&
        code &&
        !props.recoveryMode &&
        failure instanceof ApiError &&
        failure.status === 428
      ) {
        setEmailSignupCode(code);
        return;
      }
      setFailedAction(action);
      if (action === 'resend') {
        const uncertain =
          !(failure instanceof ApiError) ||
          (failure.status >= 500 && failure.status !== 503);
        setUncertainResend(uncertain);
        if (
          failure instanceof ApiError &&
          failure.retryAfterSeconds &&
          challenge
        ) {
          setChallenge({
            ...challenge,
            resendAfter: new Date(
              Date.now() + failure.retryAfterSeconds * 1000,
            ).toISOString(),
          });
        }
      }
      if (failure instanceof ApiError && failure.status === 401)
        setError(
          props.enrollmentPhone
            ? 'Пароль или код неверный либо срок действия кода истёк.'
            : signupToken
              ? 'Срок регистрации истёк. Запросите новый код.'
              : 'Код неверный или истёк.',
        );
      else if (failure instanceof ApiError && failure.status === 429) {
        if (
          failure.limitReason === 'verification' &&
          challenge &&
          failure.retryAfterSeconds
        ) {
          const now = Date.now();
          setChallenge({
            ...challenge,
            expiresAt: new Date(now).toISOString(),
            resendAfter: new Date(
              now + failure.retryAfterSeconds * 1000,
            ).toISOString(),
          });
          setError(failure.message);
          if (resumeSms) writePendingSignInSms(null);
          return;
        }
        const pending = resumeSms ? readPendingSignInSms() : null;
        if (
          pending &&
          pending.requestKey === lastSend.current?.key &&
          (action === 'request' || action === 'resend')
        ) {
          if (action === 'resend' && challenge) {
            const resendAfter = failure.retryAfterSeconds
              ? new Date(
                  Date.now() + failure.retryAfterSeconds * 1000,
                ).toISOString()
              : challenge.resendAfter;
            writePendingSignInSms({
              ...pending,
              until: Date.parse(challenge.expiresAt),
              challenge: { ...challenge, resendAfter },
            });
          } else writePendingSignInSms(null);
        }
        if (action === 'request' && failure.retryAfterSeconds) {
          const now = Date.now(),
            until = now + failure.retryAfterSeconds * 1000;
          setRetryWindows((previous) => {
            const next = new Map(
              [...previous].filter(([, value]) => value.until > now),
            );
            next.set(normalized, {
              until,
              limitReason: failure.limitReason,
            });
            return next;
          });
        } else if (action === 'resend' && !email && failure.retryAfterSeconds) {
          const nextTime = formatNextCode(
            Date.now() + failure.retryAfterSeconds * 1000,
            failure.limitReason,
          );
          setError(
            `Новое СМС не отправлено. ${smsLimitText(failure.limitReason)} Следующий запрос доступен: ${nextTime}.`,
          );
        } else setError('Слишком много запросов. Попробуйте позже.');
      } else if (
        failure instanceof ApiError &&
        failure.status === 503 &&
        (action === 'request' || action === 'resend')
      ) {
        if (
          resumeSms &&
          readPendingSignInSms()?.requestKey === lastSend.current?.key
        )
          writePendingSignInSms(null);
        lastSend.current = null;
        setError(codeDeliveryUnavailable);
      } else if (failure instanceof TypeError)
        setError(
          'Не удалось связаться с порталом. Проверьте подключение и попробуйте ещё раз.',
        );
      else
        setError(
          failure instanceof Error ? failure.message : 'Попробуйте ещё раз.',
        );
    } finally {
      if (request === epoch.current) {
        lock.current = null;
        setOperation(null);
      }
    }
  }

  function continueWithIdentifier(usePassword = passwordChosen) {
    if (!identifier || busy) return;
    if (!normalized) {
      setError('Введите email, ID пользователя или основной телефон.');
      destinationField.current?.focus();
      return;
    }
    const isId =
      /^[1-9][0-9]{0,18}$/.test(normalized) &&
      (normalized.length < 19 || normalized <= '9223372036854775807');
    if (passwordPhone) {
      identifier.onPassword(passwordPhone);
      return;
    }
    if (!isId && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError(
        'Введите основной телефон, адрес электронной почты или цифровой ID пользователя.',
      );
      destinationField.current?.focus();
      return;
    }
    if (isId || !identifier.emailAvailable || usePassword)
      identifier.onPassword(normalized);
    else void execute('request');
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (
      (emailSignupCode || signupToken) &&
      (!signupFieldsValid(form, signupMode) || !signupDocumentsAccepted(form))
    )
      return;
    if (emailSignupCode) void execute('confirm', form, emailSignupCode);
    else if (signupToken) void execute('register', form);
    else if (challenge && props.onEnrolled) void execute('enroll', form);
    else if (!challenge && identifier) continueWithIdentifier();
    else if (!challenge) void execute('request');
  }
  const codeDialog = Boolean(challenge && props.onSession && !emailSignupCode);
  const { onCodeStepChange } = props;
  useEffect(
    () => onCodeStepChange?.(codeDialog),
    [codeDialog, onCodeStepChange],
  );
  const identifierError = Boolean(
    identifier && !codeDialog && !emailSignupCode && error,
  );
  const hasOtherMethods = identifier?.emailAvailable;
  const recoveryLink = identifier && (
    <Link className="auth-secondary" href={identifier.recoveryHref}>
      Забыли пароль?
    </Link>
  );
  return (
    <>
      {props.enrollmentPhone ? (
        <h4>Подключить вход по SMS</h4>
      ) : 'fixedDestination' in props && props.fixedDestination ? (
        <h4>Подтвердите смену пароля</h4>
      ) : (
        <h1>
          {emailSignupCode || signupToken
            ? 'Завершить регистрацию'
            : props.recoveryMode
              ? 'Восстановить доступ'
              : passwordChosen
                ? 'Вход с паролем'
                : (props.entryTitle ?? 'Вход или регистрация')}
        </h1>
      )}
      {identifier && !emailSignupCode && !challenge && (
        <AuthEntryModes
          register={false}
          busy={busy}
          onLogin={() => destinationField.current?.focus()}
          onRegister={() => identifier.onRegister(destination.trim())}
        />
      )}
      {signupToken && (
        <p className="registration-expectations">
          После регистрации откроется кабинет. Подтвердите почту по ссылке из
          письма.
        </p>
      )}
      <form
        className={
          (props.compactEntry ? 'account-form' : 'account-form panel') +
          (signupToken ? ' account-compact-settings' : '')
        }
        onChange={(event) => {
          if (signupToken || emailSignupCode)
            setSignupFieldsReady(
              signupFieldsValid(new FormData(event.currentTarget), signupMode),
            );
        }}
        onSubmit={submit}
      >
        <label>
          {identifier
            ? 'Email, ID или телефон'
            : email
              ? 'Email'
              : props.compactEntry
                ? 'Телефон'
                : 'Мобильный телефон'}
          <input
            ref={destinationField}
            type={identifier ? 'text' : email ? 'email' : 'tel'}
            autoComplete={identifier ? 'username' : email ? 'email' : 'tel'}
            aria-describedby={
              identifierError
                ? phoneHintId + '-error'
                : showPhoneHint
                  ? phoneHintId
                  : undefined
            }
            aria-invalid={(identifierError && !failedAction) || undefined}
            autoCapitalize={email ? 'none' : undefined}
            maxLength={identifier ? 254 : undefined}
            autoFocus={props.compactEntry}
            value={visibleDestination}
            onFocus={(event) => {
              if (prefixIdentifier && !destination)
                event.currentTarget.setSelectionRange(2, 2);
            }}
            onClick={(event) => {
              if (
                prefixIdentifier &&
                !destination &&
                event.currentTarget.selectionStart ===
                  event.currentTarget.selectionEnd
              )
                event.currentTarget.setSelectionRange(2, 2);
            }}
            readOnly={
              'fixedDestination' in props && Boolean(props.fixedDestination)
            }
            disabled={
              committed ||
              Boolean(challenge) ||
              Boolean(signupToken) ||
              Boolean(props.enrollmentPhone)
            }
            required
            onBlur={() => {
              if (
                !email &&
                !challenge &&
                destination &&
                destination !== '+7' &&
                !normalized
              )
                setError(invalidSmsPhoneInput);
            }}
            onPaste={(event) => {
              const field = event.currentTarget;
              if (
                prefixIdentifier &&
                !field.readOnly &&
                (!destination ||
                  (field.selectionStart === 0 &&
                    field.selectionEnd === field.value.length))
              ) {
                const pasted = event.clipboardData.getData('text').trim();
                if (pasted) {
                  event.preventDefault();
                  resetChallenge();
                  setDestination(pasted);
                }
                return;
              }
              if (email || field.readOnly) return;
              const replacingNumber =
                field.selectionEnd === destination.length &&
                (field.selectionStart === 0 ||
                  (destination.startsWith('+7') && field.selectionStart === 2));
              if (
                destination !== '+7' &&
                destination !== '' &&
                !replacingNumber
              )
                return;
              const pasted = normalizeSmsPhoneInput(
                event.clipboardData.getData('text'),
              );
              if (!pasted) return;
              event.preventDefault();
              resetChallenge();
              defaultPhonePrefix.current = false;
              setDestination(pasted);
            }}
            onChange={(event) => {
              resetChallenge();
              const value = event.target.value;
              if (email) {
                setDestination(
                  prefixIdentifier
                    ? editLoginIdentifier(destination, value)
                    : value,
                );
                return;
              }
              const next = editPhoneInput(
                value,
                destination === '+7' && defaultPhonePrefix.current,
              );
              // A second eight may belong to the subscriber after an explicit prefix.
              defaultPhonePrefix.current =
                value === '' || (value === '+7' && destination.length > 2);
              setDestination(next);
            }}
          />
        </label>
        {showPhoneHint && (
          <small id={phoneHintId}>Введите 10 цифр после +7.</small>
        )}
        {identifierError && (
          <p
            ref={requestFailure}
            tabIndex={-1}
            id={phoneHintId + '-error'}
            role="alert"
          >
            {error}
          </p>
        )}
        {identifier &&
          !challenge &&
          !signupToken &&
          passwordPhone &&
          /^[1-9]\d+$/.test(destination.trim()) && (
            <Button
              type="button"
              className="auth-secondary"
              disabled={busy}
              onClick={() => identifier.onPassword(destination.trim())}
            >
              Использовать эти цифры как ID
            </Button>
          )}
        {challenge && props.onEnrolled && (
          <label>
            Код из SMS
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              disabled={busy}
            />
          </label>
        )}
        {challenge && props.enrollmentPhone && (
          <label>
            Текущий пароль
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              disabled={busy}
            />
          </label>
        )}
        {(signupToken || emailSignupCode) && (
          <RegistrationFields
            key={signupMode}
            busy={busy}
            fieldsReady={signupFieldsReady}
            documentsReady={signupDocumentsReady}
            mode={signupMode}
            onDocumentsReady={setSignupDocumentsReady}
          />
        )}
        {retryUntil && !challenge && !signupToken && (
          <p ref={requestFailure} tabIndex={-1} role="status">
            {email ? 'Новое письмо не отправлено.' : 'Новое СМС не отправлено.'}{' '}
            {smsLimitText(retryWindow?.limitReason)} Следующий запрос доступен:{' '}
            <time dateTime={new Date(retryUntil).toISOString()}>
              {formatNextCode(retryUntil, retryWindow?.limitReason)}
            </time>
            .
            {resumeSms &&
              props.compactEntry &&
              ' Уже зарегистрированы? Войдите с паролем сейчас.'}
          </p>
        )}
        {!codeDialog && (
          <Button
            className={
              signupToken || emailSignupCode
                ? `primary registration-submit ${authStyles.withProgress}`
                : props.compactEntry
                  ? 'primary'
                  : undefined
            }
            type="submit"
            aria-busy={busy}
            disabled={
              busy ||
              (Boolean(identifier) &&
                !challenge &&
                !signupToken &&
                !emailSignupCode &&
                (!normalized || normalized === '+7')) ||
              (Boolean(signupToken || emailSignupCode) &&
                (!signupDocumentsReady || !signupFieldsReady)) ||
              (!email &&
                props.compactEntry &&
                !challenge &&
                !signupToken &&
                !normalized) ||
              (!passwordChosen &&
                !signupToken &&
                !challenge &&
                Boolean(retryUntil))
            }
          >
            {busy && (
              <LoaderCircle
                className={authStyles.progressIcon}
                size={16}
                aria-hidden="true"
              />
            )}
            {signupToken || emailSignupCode
              ? 'Создать аккаунт'
              : challenge
                ? 'Подключить'
                : identifier
                  ? 'Продолжить'
                  : resumeOffer && resumeOffer.phone === normalized
                    ? 'Ввести полученный код'
                    : 'Получить код'}
          </Button>
        )}
        {!codeDialog && !emailSignupCode && recoveryLink}
        {(signupToken ||
          emailSignupCode ||
          (challenge && props.onEnrolled)) && (
          <Button disabled={busy} onClick={() => resetChallenge(true)}>
            {email
              ? 'Запросить новый код или изменить email'
              : 'Запросить новый код или изменить номер'}
          </Button>
        )}
        {identifier?.smsAvailable && !emailSignupCode && (
          <Button
            className="auth-secondary"
            disabled={committed}
            onClick={() => props.onOther()}
          >
            Войти по SMS
          </Button>
        )}
        {hasOtherMethods && !emailSignupCode && (
          <details className="auth-alternatives">
            <summary className="auth-secondary">Другой способ</summary>
            {identifier.emailAvailable && (
              <Button
                className="auth-secondary"
                disabled={busy}
                onClick={(event) => {
                  const next = !passwordChosen;
                  setPasswordChosen(next);
                  const menu = event.currentTarget.closest('details');
                  if (menu) menu.open = false;
                  setError('');
                  destinationField.current?.focus();
                  if (next && normalized) continueWithIdentifier(true);
                }}
              >
                {passwordChosen ? 'Войти по коду' : 'Войти с паролем'}
              </Button>
            )}
          </details>
        )}
        {!identifier && !props.hideOtherOption && (
          <Button
            className={
              props.compactEntry
                ? resumeSms && retryUntil
                  ? 'primary'
                  : 'auth-secondary'
                : undefined
            }
            disabled={committed}
            onClick={() => {
              if (
                lock.current &&
                lock.current !== 'request' &&
                lock.current !== 'resend'
              )
                return;
              resetChallenge();
              if (resumeSms && props.compactEntry && normalized)
                props.onOther(normalized);
              else props.onOther();
            }}
          >
            {props.enrollmentPhone || 'fixedDestination' in props
              ? 'Отмена'
              : props.compactEntry && !email && !props.recoveryMode
                ? 'Войти с паролем'
                : 'Другой способ'}
          </Button>
        )}
        {notice && <p role="status">{notice}</p>}
        {!codeDialog && !identifierError && error && (
          <p ref={requestFailure} tabIndex={-1} role="alert">
            {error}
          </p>
        )}
      </form>
      {codeDialog && challenge && (
        <CodeDialog
          key={challenge.challengeId}
          channel={props.channel}
          destination={destination}
          delivery={challenge.delivery ?? 'accepted'}
          resendAfter={challenge.resendAfter}
          expiresAt={challenge.expiresAt}
          verifying={operation === 'confirm'}
          sending={operation === 'resend'}
          uncertainResend={uncertainResend}
          error={
            error ||
            (challenge.delivery === 'unavailable'
              ? smsDeliveryFailure(
                  tracksSms ? challenge.deliveryError : undefined,
                  codeDeliveryUnavailable,
                )
              : '')
          }
          verificationFailed={failedAction === 'confirm'}
          onConfirm={(code) => void execute('confirm', undefined, code)}
          onResend={() => void execute('resend')}
          onClose={() => resetChallenge(true)}
        />
      )}
    </>
  );
}
