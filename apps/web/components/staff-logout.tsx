'use client';

import { useEffect, useState } from 'react';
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
  async function logout() {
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
      <button type="button" disabled={busy} onClick={logout}>
        Выйти
      </button>
      {error && <span role="alert">Не удалось выйти. Повторите попытку.</span>}
    </>
  );
}
