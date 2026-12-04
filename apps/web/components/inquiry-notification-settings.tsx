'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/client';

type Settings = {
  email: boolean;
  sms: boolean;
  cities: string[];
  emailRecipient: string | null;
  smsRecipient: string | null;
  externalAvailable: boolean;
};
const endpoint = 'v1/account/inquiry-preferences';

function DeliveryForm({ seller }: { seller: boolean }) {
  const [settings, setSettings] = useState<Settings>();
  const [cities, setCities] = useState('');
  const [email, setEmail] = useState(false);
  const [sms, setSms] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);
  const mounted = useRef(false);
  const writing = useRef(false);

  function show(value: Settings) {
    setSettings(value);
    setCities(value.cities.join(', '));
    setEmail(value.email);
    setSms(value.sms);
  }
  useEffect(() => {
    let active = true;
    mounted.current = true;
    api<Settings>(endpoint)
      .then((value) => {
        if (active) show(value);
      })
      .catch(() => {
        if (active) setError('Не удалось загрузить настройки уведомлений.');
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [retry]);

  const selected = cities
    .split(',')
    .map((city) => city.trim())
    .filter(Boolean);
  const changes = {
    ...(settings && email !== settings.email && { email }),
    ...(settings && sms !== settings.sms && { sms }),
    ...(seller &&
      settings &&
      JSON.stringify(selected) !== JSON.stringify(settings.cities) && {
        cities: selected,
      }),
  };
  async function save() {
    if (writing.current || !settings || !Object.keys(changes).length) return;
    setError('');
    setSaved(false);
    if (selected.length > 30 || selected.some((city) => city.length > 100)) {
      setError(
        'Укажите до 30 городов. В названии города может быть до 100 символов.',
      );
      return;
    }
    writing.current = true;
    setSaving(true);
    try {
      const updated = await api<Settings>(endpoint, 'PATCH', changes);
      if (mounted.current) {
        show(updated);
        setSaved(true);
      }
    } catch {
      if (mounted.current)
        setError(
          'Не удалось сохранить настройки. Проверьте связь и повторите.',
        );
    } finally {
      writing.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!settings &&
        (error ? (
          <button
            type="button"
            onClick={() => {
              setError('');
              setRetry((n) => n + 1);
            }}
          >
            Повторить загрузку
          </button>
        ) : (
          <p role="status">Загружаем настройки…</p>
        ))}
      {settings && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {seller && (
            <p>
              Сообщения по объявлению получает в своём кабинете сотрудник,
              который разместил объект.
            </p>
          )}
          <fieldset disabled={saving}>
            <legend>Куда присылать уведомления</legend>
            <label className="check-row">
              <input
                type="checkbox"
                checked={email}
                disabled={
                  !settings.email &&
                  (!settings.externalAvailable || !settings.emailRecipient)
                }
                onChange={(e) => {
                  setSaved(false);
                  setEmail(e.target.checked);
                }}
              />
              <span>
                Почта ·{' '}
                {settings.emailRecipient ?? 'подтвердите адрес в профиле'}
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={sms}
                disabled={
                  !settings.sms &&
                  (!settings.externalAvailable || !settings.smsRecipient)
                }
                onChange={(e) => {
                  setSaved(false);
                  setSms(e.target.checked);
                }}
              />
              <span>
                СМС · {settings.smsRecipient ?? 'подтвердите основной телефон'}
              </span>
            </label>
            {!settings.externalAvailable && (
              <p>
                Рассылка уведомлений по почте и СМС пока отключена на портале.
              </p>
            )}
            <Link href="/account?section=contacts">Профиль и контакты</Link>
          </fieldset>
          {seller && (
            <label>
              Города для уведомлений об обращениях
              <input
                value={cities}
                disabled={saving}
                onChange={(event) => {
                  setSaved(false);
                  setCities(event.target.value);
                }}
                aria-describedby="inquiry-cities-help"
                placeholder="Например, Долгопрудный, Лобня, Химки"
              />
              <span id="inquiry-cities-help">
                Укажите города через запятую. Пустое поле означает все города.
                Переписка с клиентами сохраняется по каждому объекту.
              </span>
            </label>
          )}
          <button
            type="submit"
            disabled={saving || !Object.keys(changes).length}
          >
            Сохранить настройки
          </button>
          {saved && <p role="status">Настройки уведомлений сохранены.</p>}
        </form>
      )}
    </>
  );
}

export default function InquiryNotificationSettings({
  role,
}: {
  role: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="advanced-filters"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Получатели и каналы уведомлений</summary>
      {open && (
        <DeliveryForm
          seller={['agent', 'agency', 'owner', 'developer'].includes(role)}
        />
      )}
    </details>
  );
}
