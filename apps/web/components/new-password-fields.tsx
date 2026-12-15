import { Button } from '@raui/ui';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import styles from './auth-dialog.module.css';

function PasswordField({
  inputRef,
  name,
  label,
  ruleId,
  minimum,
  busy,
  onChange,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  name: 'password' | 'confirmation';
  label: string;
  ruleId: string;
  minimum: number;
  busy: boolean;
  onChange: () => void;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const revealed = visible && !busy;
  const action =
    (revealed ? 'Скрыть ' : 'Показать ') +
    (name === 'password' ? 'новый пароль' : 'повтор пароля');

  useEffect(() => {
    if (!visible) return;
    const form = inputRef.current?.form;
    const hide = () => setVisible(false);
    const onVisibilityChange = () => {
      if (document.hidden) hide();
    };
    form?.addEventListener('submit', hide);
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      form?.removeEventListener('submit', hide);
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [inputRef, visible]);

  return (
    <div className="auth-password-group">
      <label htmlFor={id}>{label}</label>
      <div className="auth-password-control">
        <input
          ref={inputRef}
          id={id}
          type={revealed ? 'text' : 'password'}
          name={name}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={minimum}
          maxLength={128}
          required
          disabled={busy}
          aria-describedby={ruleId}
          onChange={onChange}
        />
        <Button
          type="button"
          aria-label={action}
          title={action}
          aria-controls={id}
          disabled={busy}
          // Cancelling pointerdown also suppresses the tap on mobile WebKit.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible((shown) => !shown)}
        >
          {revealed ? (
            <EyeOff size={20} aria-hidden />
          ) : (
            <Eye size={20} aria-hidden />
          )}
        </Button>
      </div>
    </div>
  );
}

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

  const fieldProps = { ruleId, minimum, busy, onChange: check };
  return (
    <>
      <PasswordField
        {...fieldProps}
        inputRef={password}
        name="password"
        label="Новый пароль"
      />
      <PasswordField
        {...fieldProps}
        inputRef={confirmation}
        name="confirmation"
        label={confirmationLabel}
      />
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
