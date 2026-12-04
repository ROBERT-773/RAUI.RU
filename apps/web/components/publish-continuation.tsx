'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/client';

export default function PublishContinuation() {
  const router = useRouter();
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api<{ drafts: number }>('v1/listings/summary')
      .then(({ drafts }) => {
        if (!active) return;
        if (!Number.isSafeInteger(drafts) || drafts < 0) {
          setUnavailable(true);
          return;
        }
        router.replace(drafts > 0 ? '/account/listings?status=draft' : '/account/listings#new-listing');
      })
      .catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [router, attempt]);

  return unavailable ? (
    <section className="panel">
      <p role="alert">Не удалось проверить сохранённые черновики.</p>
      <button type="button" onClick={() => { setUnavailable(false); setAttempt(value => value + 1); }}>
        Повторить проверку
      </button>
      <p><a href="/account/listings">Открыть мои объявления</a></p>
    </section>
  ) : <p role="status">Открываем подачу объявления…</p>;
}
