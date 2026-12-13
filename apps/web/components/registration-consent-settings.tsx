import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/client';

const endpoint = 'v1/auth/profile/registration-processing-consent';
type ConsentStatus = { active: boolean };

function ConsentSettings() {
  const [consent, setConsent] = useState<ConsentStatus>();
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [withdrawal, setWithdrawal] = useState<'idle' | 'pending' | 'failed'>(
    'idle',
  );
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    api<ConsentStatus>(endpoint)
      .then((status) => {
        if (typeof status?.active !== 'boolean') throw new Error();
        if (current) setConsent(status);
      })
      .catch(() => {
        if (current) setLoadError(true);
      });
    return () => {
      current = false;
    };
  }, [retry]);

  async function withdraw() {
    if (submitting.current) return;
    submitting.current = true;
    setWithdrawal('pending');
    try {
      const status = await api<ConsentStatus>(endpoint, 'DELETE');
      if (status?.active !== false) throw new Error();
      setConsent(status);
      setWithdrawal('idle');
    } catch {
      setWithdrawal('failed');
    } finally {
      submitting.current = false;
    }
  }

  return (
    <>
      <p>
        <Link href="/consent/registration">
          Текст согласия на обработку данных
        </Link>
      </p>
      {loadError ? (
        <>
          <p role="alert">Не удалось загрузить сведения о согласии.</p>
          <button
            type="button"
            onClick={() => {
              setLoadError(false);
              setRetry((previous) => previous + 1);
            }}
          >
            Повторить загрузку
          </button>
        </>
      ) : consent?.active ? (
        <button
          type="button"
          disabled={withdrawal === 'pending'}
          onClick={() => void withdraw()}
        >
          {withdrawal === 'pending'
            ? 'Отзываем согласие…'
            : 'Отозвать согласие'}
        </button>
      ) : (
        <p role="status">
          {consent
            ? 'Действующего согласия нет.'
            : 'Проверяем статус согласия…'}
        </p>
      )}
      {withdrawal === 'failed' && (
        <p role="alert">Не удалось отозвать согласие. Попробуйте ещё раз.</p>
      )}
    </>
  );
}

export default function RegistrationConsentSettings() {
  const [opened, setOpened] = useState(false);
  return (
    <details
      id="registration-processing-consent"
      className="advanced-filters"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>Согласие при регистрации</summary>
      {opened && <ConsentSettings />}
    </details>
  );
}
