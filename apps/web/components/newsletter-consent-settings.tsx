import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/client';
import NewsletterConsent, {
  newsletterConsentVersion,
} from './newsletter-consent';

const endpoint = 'v1/auth/newsletter-consent';
type Consent = { subscribed: boolean; eligible?: boolean };

function NewsletterSettings({ emailVerified }: { emailVerified: boolean }) {
  const [consent, setConsent] = useState<Consent>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    let active = true;
    api<Consent>(endpoint)
      .then((value) => {
        if (typeof value?.subscribed !== 'boolean') throw new Error();
        if (active) setConsent(value);
      })
      .catch(() => {
        if (active) setError('Не удалось загрузить настройку рассылки.');
      });
    return () => {
      active = false;
    };
  }, [retry]);

  async function save(subscribed: boolean) {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const updated = await api<Consent>(endpoint, 'PATCH', {
        subscribed,
        ...(subscribed && { consentVersion: newsletterConsentVersion }),
      });
      if (typeof updated?.subscribed !== 'boolean') throw new Error();
      setConsent(updated);
      setStatus(
        updated.subscribed ? 'Согласие сохранено.' : 'Согласие отозвано.',
      );
    } catch {
      setError('Не удалось сохранить настройку рассылки. Попробуйте ещё раз.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {consent ? (
        <NewsletterConsent
          checked={consent.subscribed}
          disabled={saving}
          onChange={(event) => void save(event.currentTarget.checked)}
        />
      ) : error ? (
        <button
          type="button"
          onClick={() => {
            setError('');
            setRetry((previous) => previous + 1);
          }}
        >
          Повторить загрузку
        </button>
      ) : (
        <p role="status">Загружаем настройку рассылки…</p>
      )}
      {consent?.subscribed && consent.eligible === false && !emailVerified && (
        <p>
          Подтвердите адрес электронной почты, чтобы получать письма.{' '}
          <Link href="/account?section=contacts">Профиль и контакты</Link>
        </p>
      )}
      {saving && <p role="status">Сохраняем настройку рассылки…</p>}
      {status && <p role="status">{status}</p>}
    </>
  );
}

export default function NewsletterConsentSettings({
  emailVerified,
}: {
  emailVerified: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <details
      className="advanced-filters"
      onToggle={(event) => {
        if (event.currentTarget.open) setLoaded(true);
      }}
    >
      <summary>Новости и предложения РАУИ по почте</summary>
      {loaded && <NewsletterSettings emailVerified={emailVerified} />}
    </details>
  );
}
