import styles from './auth-dialog.module.css';

export default function AuthEntryModes({
  register,
  busy,
  onLogin,
  onRegister,
}: {
  register: boolean;
  busy: boolean;
  onLogin?: () => void;
  onRegister?: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Вход или регистрация"
      className={styles.modes}
    >
      <button
        type="button"
        aria-pressed={!register}
        disabled={busy}
        onClick={onLogin}
      >
        Вход
      </button>
      <button
        type="button"
        aria-pressed={register}
        disabled={busy}
        onClick={onRegister}
      >
        Регистрация
      </button>
    </div>
  );
}
