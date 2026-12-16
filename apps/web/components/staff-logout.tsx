'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, setCsrf } from '../lib/client';
import {
  announceFeedbackIdentityChange,
  clearFeedbackDraft,
} from '../lib/feedback-draft';

export default function StaffLogout() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let generation = 0;
    function refresh() {
      const current = ++generation;
      api('v1/auth/csrf').then(
        () => {
          if (current === generation) setSignedIn(true);
        },
        (failure: unknown) => {
          if (
            current === generation &&
            failure instanceof ApiError &&
            failure.status === 401
          )
            setSignedIn(false);
        },
      );
    }
    refresh();
    window.addEventListener('raui-session-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      generation++;
      window.removeEventListener('raui-session-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return signedIn ? <SessionLogout destination="/admin" /> : null;
}

export function SessionLogout({
  destination,
}: {
  destination: '/' | '/admin' | '/admin/login';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const staff = destination === '/admin/login';
  const notice = useId();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (
      staff &&
      error &&
      (document.activeElement === document.body ||
        document.activeElement === button.current)
    ) {
      button.current?.focus({ preventScroll: true });
    }
  }, [staff, error]);
  async function logout() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await api('v1/auth/logout', 'POST');
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 401)) {
        setError(true);
        setBusy(false);
        return;
      }
    }
    clearFeedbackDraft();
    announceFeedbackIdentityChange();
    try {
      setCsrf('');
    } catch {
      /* The server has already revoked the session. */
    }
    window.location.replace(destination);
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={busy}
        onClick={logout}
        aria-busy={staff ? busy : undefined}
        aria-describedby={staff ? notice : undefined}
      >
        {staff && busy
          ? 'Выходим…'
          : staff && error
            ? 'Повторить выход'
            : 'Выйти'}
      </button>
      {staff ? (
        <span
          id={notice}
          className="rd-staff-logout-note"
          role={error ? 'alert' : 'status'}
          aria-atomic="true"
        >
          {error
            ? 'Не удалось выйти. Повторите попытку.'
            : busy
              ? 'Завершаем сеанс…'
              : 'Вы выйдете только из этого браузера.'}
        </span>
      ) : (
        error && <span role="alert">Не удалось выйти. Повторите попытку.</span>
      )}
    </>
  );
}
