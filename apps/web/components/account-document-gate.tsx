'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useRef, type ReactNode } from 'react';
import { api, ApiError, setCsrf } from '../lib/client';
import {
  announceFeedbackIdentityChange,
  clearFeedbackDraft,
} from '../lib/feedback-draft';
import RegistrationDocuments, {
  registrationAcceptance,
} from './registration-documents';

type Profile = { id: string; display_name: string; documentsAccepted: boolean };
type GateState = 'checking' | 'open' | 'error' | Profile;
const documentCheckFailure = 'Не удалось проверить документы аккаунта.';
const publicAccountPages = new Set([
  '/account/forgot-password',
  '/account/reset-password',
  '/account/verify-email',
]);

export default function AccountDocumentGate({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  if (
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/consent/registration' ||
    pathname === '/consent/newsletter' ||
    pathname === '/support' ||
    pathname.startsWith('/support/') ||
    publicAccountPages.has(pathname)
  )
    return children;
  const privatePage = /^\/(?:account|admin)(?:\/|$)/.test(pathname);
  return (
    <Gate key={privatePage ? pathname : 'public'} privatePage={privatePage}>
      {children}
    </Gate>
  );
}
function Gate({
  privatePage,
  children,
}: {
  privatePage: boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<GateState>(
    privatePage ? 'checking' : 'open',
  );
  const [retry, setRetry] = useState(0);
  const [problem, setProblem] = useState(documentCheckFailure);
  const generation = useRef(0);
  const needsCheck = useRef(privatePage);
  useEffect(() => {
    const currentGeneration = generation;
    let refreshing = false;
    async function refresh() {
      const current = ++currentGeneration.current;
      refreshing = true;
      try {
        const profile = await api<Profile>('v1/auth/me');
        if (current !== currentGeneration.current) return;
        if (profile.documentsAccepted === true) {
          needsCheck.current = privatePage;
          setState('open');
        } else if (profile.documentsAccepted === false && profile.id) {
          needsCheck.current = true;
          setState(profile);
        } else {
          setProblem(documentCheckFailure);
          setState('error');
        }
      } catch (error) {
        if (current !== currentGeneration.current) return;
        if (error instanceof ApiError && error.status === 401) {
          needsCheck.current = privatePage;
          setState('open');
        } else {
          setProblem(
            error instanceof ApiError && error.status === 429
              ? error.message
              : documentCheckFailure,
          );
          setState('error');
        }
      } finally {
        if (current === currentGeneration.current) refreshing = false;
      }
    }
    const gate = () => {
      needsCheck.current = true;
      setState('checking');
      void refresh();
    };
    const verify = () => {
      if (
        needsCheck.current &&
        !refreshing &&
        document.visibilityState !== 'hidden'
      )
        void refresh();
    };
    const sessionChange = (event: Event) => {
      if (!needsCheck.current) return;
      if (
        event instanceof CustomEvent &&
        event.detail?.documentsAccepted === true
      )
        void refresh();
      else gate();
    };
    if (needsCheck.current) void refresh();
    window.addEventListener('raui-documents-required', gate);
    window.addEventListener('raui-session-changed', sessionChange);
    window.addEventListener('focus', verify);
    window.addEventListener('pageshow', verify);
    document.addEventListener('visibilitychange', verify);
    return () => {
      currentGeneration.current++;
      window.removeEventListener('raui-documents-required', gate);
      window.removeEventListener('raui-session-changed', sessionChange);
      window.removeEventListener('focus', verify);
      window.removeEventListener('pageshow', verify);
      document.removeEventListener('visibilitychange', verify);
    };
  }, [privatePage, retry]);
  if (state === 'open') return children;
  if (state === 'checking')
    return (
      <main id="content">
        <p role="status">Проверяем доступ к аккаунту…</p>
      </main>
    );
  if (state === 'error')
    return (
      <main id="content">
        <p role="alert">{problem}</p>
        <button
          onClick={() => {
            setState('checking');
            setRetry((v) => v + 1);
          }}
        >
          Повторить проверку
        </button>{' '}
        <Link href="/support?write=1">Служба поддержки</Link>
      </main>
    );
  return (
    <Confirmation
      key={state.id}
      user={state}
      onRecheck={() => {
        generation.current++;
        needsCheck.current = true;
        setState('checking');
        setRetry((n) => n + 1);
      }}
    />
  );
}
function Confirmation({
  user,
  onRecheck,
}: {
  user: Profile;
  onRecheck: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outdated, setOutdated] = useState(false);
  const lock = useRef(false);
  return (
    <main id="content">
      <form
        className="account-form panel"
        onSubmit={async (event) => {
          event.preventDefault();
          if (lock.current || !event.currentTarget.reportValidity()) return;
          const acceptance = registrationAcceptance(
            new FormData(event.currentTarget),
          );
          lock.current = true;
          setBusy(true);
          setError('');
          try {
            const result = await api<{ documentsAccepted: boolean }>(
              'v1/auth/document-acceptance',
              'POST',
              { ...acceptance, expectedUserId: user.id },
            );
            if (result.documentsAccepted !== true) throw new Error();
            onRecheck();
          } catch (failure) {
            if (
              failure instanceof ApiError &&
              [401, 409].includes(failure.status)
            )
              onRecheck();
            else if (failure instanceof ApiError && failure.status === 400) {
              setOutdated(true);
              setError(
                'Редакции документов изменились. Обновите страницу, чтобы прочитать действующие документы.',
              );
            } else
              setError(
                'Не удалось сохранить подтверждение. Попробуйте ещё раз.',
              );
          } finally {
            lock.current = false;
            setBusy(false);
          }
        }}
      >
        <h1>Документы аккаунта</h1>
        <p>
          {user.display_name ? user.display_name + ', чтобы' : 'Чтобы'}{' '}
          продолжить работу в кабинете, ознакомьтесь с документами.
        </p>
        <RegistrationDocuments disabled={busy} />
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          {outdated ? (
            <button type="button" onClick={() => window.location.reload()}>
              Обновить страницу
            </button>
          ) : (
            <button type="submit" className="primary" disabled={busy}>
              Продолжить
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              setError('');
              try {
                await api('v1/auth/logout', 'POST');
              } catch (failure) {
                if (!(failure instanceof ApiError && failure.status === 401)) {
                  setError('Не удалось выйти. Попробуйте ещё раз.');
                  return;
                }
              } finally {
                lock.current = false;
                setBusy(false);
              }
              setCsrf('');
              clearFeedbackDraft();
              announceFeedbackIdentityChange();
              window.dispatchEvent(new Event('raui-session-changed'));
              onRecheck();
            }}
          >
            Выйти
          </button>
        </div>
        <Link href="/support?write=1">Служба поддержки</Link>
      </form>
    </main>
  );
}
