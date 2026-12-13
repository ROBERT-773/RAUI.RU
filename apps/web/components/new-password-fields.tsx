import { Button } from '@raui/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import styles from './auth-dialog.module.css';

export default function NewPasswordFields({
  busy,
  minimum = 8,
  confirmationLabel = 'Повторите пароль',
  allowSave = true,
  children,
  secondaryAction,
}: {
  busy: boolean;
  minimum?: number;
  confirmationLabel?: string;
  allowSave?: boolean;
  children?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  const password = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const ruleId = useId();
  const [length, setLength] = useState(0);
  const [match, setMatch] = useState<'empty' | 'different' | 'same'>('empty');
  const longEnough = length >= minimum && length <= 128;

  function check() {
    const first = password.current?.value ?? '';
    const repeated = confirmation.current?.value ?? '';
    setLength(first.length);
    setMatch(!repeated ? 'empty' : first === repeated ? 'same' : 'different');
  }

  return (
    <>
      <label>
        Новый пароль
        <input
          ref={password}
          className="ym-hide-content ym-disable-keys"
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={minimum}
          maxLength={128}
          required
          disabled={busy}
          aria-describedby={ruleId}
          onChange={check}
        />
      </label>
      <label>
        {confirmationLabel}
        <input
          ref={confirmation}
          className="ym-hide-content ym-disable-keys"
          type="password"
          name="confirmation"
          autoComplete="new-password"
          minLength={minimum}
          maxLength={128}
          required
          disabled={busy}
          aria-describedby={ruleId}
          onChange={check}
        />
      </label>
      <ul
        className={styles.passwordRules}
        id={ruleId}
        aria-label="Требования к паролю"
        aria-live="polite"
      >
        <li data-done={longEnough}>
          <span aria-hidden="true">{longEnough ? '✓' : '○'}</span>
          <span>
            От {minimum} до 128 символов{longEnough && ' — выполнено'}
          </span>
        </li>
        <li data-done={match === 'same'}>
          <span aria-hidden="true">{match === 'same' ? '✓' : '○'}</span>
          <span>
            {match === 'same'
              ? 'Пароли совпадают'
              : match === 'different'
                ? 'Пароли пока не совпадают'
                : 'Введите пароль повторно'}
          </span>
        </li>
      </ul>
      {children}
      <div className="actions">
        <Button
          type="submit"
          className={'primary ' + styles.withProgress}
          aria-busy={busy}
          disabled={busy || !allowSave || !longEnough || match !== 'same'}
        >
          {busy && (
            <LoaderCircle
              className={styles.progressIcon}
              size={16}
              aria-hidden="true"
            />
          )}
          {busy ? 'Сохраняем…' : 'Сохранить пароль'}
        </Button>
        {secondaryAction}
      </div>
    </>
  );
}
