'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@raui/ui';
import { api } from '../lib/client';

interface Subscription {
  listing_id: string;
  events: string[];
  channels: string[];
  frequency: string;
  version: number;
}
function subscriptionError(reason: unknown, fallback: string) {
  if (reason instanceof TypeError)
    return fallback + ' Проверьте подключение к интернету.';
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

export default function AccountSubscriptions() {
  const [items, setItems] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [disableError, setDisableError] = useState('');
  const active = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    let current = true;
    active.current = true;
    api<Subscription[]>('v1/account/listing-subscriptions')
      .then((value) => {
        if (current) setItems(value);
      })
      .catch((reason: unknown) => {
        if (current)
          setLoadError(
            subscriptionError(reason, 'Не удалось загрузить подписки.'),
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      active.current = false;
    };
  }, [loadAttempt]);

  function retryLoad() {
    setLoading(true);
    setLoadError('');
    setLoadAttempt((previous) => previous + 1);
  }

  async function disable(item: Subscription) {
    if (lock.current) return;
    lock.current = true;
    setBusy(item.listing_id);
    setDisableError('');
    try {
      await api(
        `v1/account/listing-subscriptions/${item.listing_id}/disable`,
        'POST',
        { version: item.version },
      );
      if (active.current)
        setItems((previous) =>
          previous.filter((row) => row.listing_id !== item.listing_id),
        );
    } catch (reason) {
      if (active.current)
        setDisableError(
          subscriptionError(
            reason,
            'Не удалось подтвердить отключение подписки.',
          ),
        );
    } finally {
      lock.current = false;
      if (active.current) setBusy('');
    }
  }
  return (
    <section aria-label="Подписки на объявления">
      <h2>Подписки на объявления</h2>
      <p>Подписки на изменения объектов не включают рекламную рассылку.</p>
      <p>
        Ежедневная подборка доступна в аккаунте: выберите канал «В аккаунте».
        Изменения появятся после очередного ежедневного выпуска. Ежедневная
        подборка по email пока недоступна. Для email выберите «Сразу»; доставка
        зависит от подключения канала и настроек аккаунта.
      </p>
      {loading && <p role="status">Загружаем подписки…</p>}
      {loadError && (
        <>
          <p role="alert">{loadError}</p>
          <Button type="button" onClick={retryLoad}>
            Повторить загрузку подписок
          </Button>
        </>
      )}
      {!loading && !loadError && !items.length && (
        <p>
          Подписок пока нет. Выберите «Подписаться на изменения» на странице
          интересующего объявления. <Link href="/search">Найти объявление</Link>
        </p>
      )}
      {items.map((item) => (
        <article className="panel" key={item.listing_id}>
          <Link href={'/listings/' + item.listing_id}>Открыть объявление</Link>
          <p>
            События:{' '}
            {item.events
              .map((event) =>
                event === 'price_drop'
                  ? 'снижение цены'
                  : 'изменение доступности',
              )
              .join(', ')}
          </p>
          <p>
            Каналы:{' '}
            {item.channels
              .map((channel) => (channel === 'email' ? 'email' : 'в аккаунте'))
              .join(', ')}
          </p>
          <p>
            Частота:{' '}
            {item.frequency === 'daily'
              ? item.channels.includes('in_app')
                ? 'ежедневная подборка в аккаунте'
                : 'ежедневная подборка по email — пока недоступна'
              : 'по мере изменений'}
          </p>
          <Button disabled={Boolean(busy)} onClick={() => void disable(item)}>
            {busy === item.listing_id ? 'Отключаем…' : 'Отключить подписку'}
          </Button>
        </article>
      ))}
      {disableError && <p role="alert">{disableError}</p>}
    </section>
  );
}
