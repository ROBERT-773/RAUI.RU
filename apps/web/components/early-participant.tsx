'use client';
import { Button } from '@raui/ui';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/client';

type Status = 'available' | 'confirmed' | 'none';
const endpoint = 'v1/account/early-participant';

export default function EarlyParticipant() {
  const [status, setStatus] = useState<Status>('none');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const active = useRef(false),
    submitting = useRef(false);
  useEffect(() => {
    let current = true;
    active.current = true;
    api<{ status: Status }>(endpoint)
      .then((value) => {
        if (current) {
          setStatus(value?.status ?? 'none');
          setError(false);
        }
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
      active.current = false;
    };
  }, [attempt]);
  async function claim() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(false);
    try {
      const result = await api<{ status: Status }>(endpoint, 'POST', {});
      if (active.current) setStatus(result.status);
    } catch {
      if (active.current) setError(true);
    } finally {
      submitting.current = false;
      if (active.current) setBusy(false);
    }
  }
  if (status === 'none' && !error) return null;
  return (
    <section aria-label="Раннее участие">
      <h3>Раннее участие</h3>
      {status === 'confirmed' && (
        <p role="status">
          За вами закреплены бесплатное размещение и стартовые бонусы.
        </p>
      )}
      {status === 'available' && (
        <>
          <p>
            Вы зарегистрировались до открытия. Закрепите бесплатное размещение и
            стартовые бонусы за своим аккаунтом.
          </p>
          <Button disabled={busy} onClick={() => void claim()}>
            Закрепить льготы
          </Button>
        </>
      )}
      {error && (
        <>
          <p role="alert">Не удалось проверить льготы раннего участника.</p>
          <Button
            onClick={() => {
              setError(false);
              setAttempt((v) => v + 1);
            }}
          >
            Проверить ещё раз
          </Button>
        </>
      )}
    </section>
  );
}
