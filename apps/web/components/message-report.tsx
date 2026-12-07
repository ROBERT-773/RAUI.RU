'use client';

import { useState } from 'react';
import { api } from '../lib/client';

export const messageReportReasons = {
  spam: 'Спам',
  abuse: 'Оскорбления',
  scam: 'Мошенничество',
  other: 'Другое',
} as const;

export function MessageReport({
  thread,
  message,
}: {
  thread: string;
  message: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  if (sent) return <p role="status">Жалоба отправлена.</p>;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Пожаловаться на сообщение
      </button>
    );

  return (
    <form
      aria-label="Жалоба на сообщение"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        const reason = new FormData(event.currentTarget).get('reason');
        setPending(true);
        setError('');
        try {
          await api(
            `v1/account/threads/${thread}/messages/${message}/report`,
            'POST',
            { reason },
          );
          setSent(true);
        } catch {
          setError('Не удалось отправить жалобу. Попробуйте ещё раз.');
        } finally {
          setPending(false);
        }
      }}
    >
      <label>
        Причина жалобы
        <select name="reason" required disabled={pending} defaultValue="">
          <option value="" disabled>
            Выберите причину
          </option>
          {Object.entries(messageReportReasons).map(([code, title]) => (
            <option key={code} value={code}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <p>Проверяющий увидит это сообщение и причину жалобы.</p>
      <div className="actions">
        <button type="submit" disabled={pending}>
          Отправить жалобу
        </button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)}>
          Отмена
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
