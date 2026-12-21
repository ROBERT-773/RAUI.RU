'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/client';
import styles from './listing-budget.module.css';

export default function ConfirmAvailability({
  id,
  version,
}: {
  id: string;
  version: number;
}) {
  const router = useRouter();
  const key = useRef<string | null>(null);
  const [state, setState] = useState<'idle' | 'pending' | 'ok' | 'error'>(
    'idle',
  );
  async function confirm() {
    if (state === 'pending' || state === 'ok') return;
    setState('pending');
    try {
      key.current ??= crypto.randomUUID();
      await api(
        'v1/listings/' + id + '/confirm-availability',
        'POST',
        { version },
        { idempotencyKey: key.current },
      );
      setState('ok');
      router.refresh();
    } catch {
      setState('error');
    }
  }
  return (
    <div className={styles.box}>
      <p>
        Если объект ещё доступен на этих условиях, подтвердите это. Покупатели и
        арендаторы увидят дату. Срок публикации останется прежним.
      </p>
      <button
        className={styles.button}
        type="button"
        disabled={state === 'pending' || state === 'ok'}
        onClick={confirm}
      >
        {state === 'pending' ? 'Подтверждаем…' : 'Подтвердить актуальность'}
      </button>
      <span role="status">
        {state === 'error'
          ? 'Не удалось подтвердить. Обновите страницу и проверьте статус объявления.'
          : state === 'ok'
            ? 'Актуальность подтверждена.'
            : ''}
      </span>
    </div>
  );
}
