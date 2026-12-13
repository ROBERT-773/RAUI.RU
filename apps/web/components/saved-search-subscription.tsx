'use client';
import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@raui/ui';
import { api, ApiError } from '../lib/client';

type Settings = {
  enabled: boolean;
  version: number;
  emailAvailable: boolean;
};

export default function SavedSearchSubscription({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const request = useRef(false);
  const controlsId = useId();
  const endpoint = 'v1/account/saved-searches/' + id + '/subscription';

  async function update(change?: Pick<Settings, 'enabled' | 'version'>) {
    if (request.current) return;
    request.current = true;
    setBusy(true);
    setError('');
    if (!change) setSettings(null);
    try {
      setSettings(
        await (change
          ? api<Settings>(endpoint, 'POST', change)
          : api<Settings>(endpoint)),
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setSettings(null);
        setError(
          'Настройки изменились. Обновите их и подтвердите выбор ещё раз.',
        );
      } else {
        setError(
          change
            ? 'Не удалось сохранить настройку писем. Попробуйте ещё раз.'
            : 'Не удалось загрузить настройку писем.',
        );
      }
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  return (
    <div>
      <Button
        type="button"
        aria-expanded={open}
        aria-controls={controlsId}
        disabled={busy}
        onClick={() => {
          setOpen(!open);
          if (!open) void update();
        }}
      >
        Письма о новых объявлениях
      </Button>
      <div id={controlsId} hidden={!open}>
        {busy && <p role="status">Обновляем настройку писем…</p>}
        {error && <p role="alert">{error}</p>}
        {!busy && !settings && (
          <Button type="button" onClick={() => void update()}>
            Обновить настройки
          </Button>
        )}
        {settings && (
          <>
            <p role="status">
              {settings.enabled
                ? 'Письма по этому поиску включены.'
                : 'Письма по этому поиску выключены.'}
            </p>
            {!settings.emailAvailable && (
              <p>
                Для доставки подтвердите email и разрешите письма в кабинете.{' '}
                <Link href="/account?section=contacts">Настройки аккаунта</Link>
              </p>
            )}
            {(settings.enabled || settings.emailAvailable) && (
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void update({
                    version: settings.version,
                    enabled: !settings.enabled,
                  })
                }
              >
                {settings.enabled ? 'Отключить письма' : 'Включить письма'}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
