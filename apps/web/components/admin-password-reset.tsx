import { useId, useRef, useState } from 'react';
import { CircleCheck, KeyRound, Mail } from 'lucide-react';
import { api, ApiError } from '../lib/client';
import styles from './admin-search.module.css';

type Recipient = {
  id: string;
  email: string;
  active: boolean;
  canResetPassword: boolean;
};

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404 || error.status === 409)
      return 'Данные изменились. Найдите пользователя заново и проверьте почту.';
    if (error.status === 429)
      return error.retryAfterSeconds
        ? `Повторите запрос через ${error.retryAfterSeconds} сек.`
        : 'Слишком много запросов. Попробуйте позже.';
    if (error.status === 503)
      return 'Почтовый сервис недоступен. Попробуйте позже.';
  }
  return 'Не удалось подтвердить отправку. Проверьте соединение и уточните, пришло ли письмо.';
}

export default function AdminPasswordReset({
  account,
  actorId,
  onDenied,
}: {
  account: Recipient;
  actorId: string;
  onDenied: () => void;
}) {
  const panelId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);
  const [state, setState] = useState<
    'idle' | 'confirm' | 'sending' | 'sent' | 'failed'
  >('idle');
  const [error, setError] = useState('');
  const pending = state === 'sending';

  if (!account.active || !account.canResetPassword || !account.email)
    return (
      <small className={styles.unavailable}>
        {!account.active
          ? 'Смена пароля недоступна для отключённого аккаунта.'
          : 'Для смены пароля нужна подтверждённая почта.'}
      </small>
    );

  function close() {
    if (sending.current) return;
    setState('idle');
    opener.current?.focus({ preventScroll: true });
  }

  async function send() {
    if (sending.current || state !== 'confirm') return;
    sending.current = true;
    setState('sending');
    try {
      const result = await api<{ accepted: boolean }>(
        'v1/admin/users/' + encodeURIComponent(account.id) + '/password-reset',
        'POST',
        { expectedActorId: actorId, expectedEmail: account.email },
        { requireSession: true },
      );
      if (!result?.accepted) throw new Error('Missing receipt');
      setState('sent');
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
        if (opener.current) onDenied();
        return;
      }
      setError(errorMessage(failure));
      setState('failed');
    } finally {
      sending.current = false;
    }
  }

  return (
    <>
      <button
        ref={opener}
        type="button"
        aria-expanded={state !== 'idle'}
        aria-controls={panelId}
        className={styles.resetTrigger}
        disabled={pending}
        onClick={() => (state === 'idle' ? setState('confirm') : close())}
      >
        <KeyRound size={17} aria-hidden /> Сменить пароль
      </button>
      <div
        id={panelId}
        className={styles.resetPanel}
        hidden={state === 'idle'}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
      >
        {(state === 'confirm' || pending) && (
          <>
            <h4 id={panelId + '-question'}>
              Отправить ссылку для смены пароля?
            </h4>
            <p id={panelId + '-recipient'}>
              <bdi>{account.email}</bdi>
            </p>
            <p>
              Ссылка действует 15 минут. Пользователь сам задаст новый пароль.
              После смены пароля потребуется войти заново на всех устройствах.
            </p>
            <div className={styles.resetActions}>
              <button
                type="button"
                className={styles.send}
                aria-describedby={panelId + '-recipient'}
                disabled={pending}
                onClick={() => void send()}
              >
                <Mail size={17} aria-hidden />{' '}
                {pending ? 'Отправляем…' : 'Отправить ссылку'}
              </button>
              <button
                type="button"
                autoFocus
                aria-describedby={
                  panelId + '-question ' + panelId + '-recipient'
                }
                disabled={pending}
                onClick={close}
              >
                Отмена
              </button>
            </div>
          </>
        )}
        {state === 'sent' && (
          <p role="status">
            <CircleCheck size={18} aria-hidden /> Ссылка отправлена на{' '}
            <bdi>{account.email}</bdi>. Она действует 15 минут.
          </p>
        )}
        {state === 'failed' && <p role="alert">{error}</p>}
        {(state === 'sent' || state === 'failed') && (
          <button type="button" autoFocus onClick={close}>
            Закрыть
          </button>
        )}
      </div>
    </>
  );
}
