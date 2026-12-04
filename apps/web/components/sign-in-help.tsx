import Link from 'next/link';
import styles from './auth-dialog.module.css';

export default function SignInHelp({
  channel,
}: {
  channel?: 'phone' | 'email';
}) {
  return (
    <details className={styles.signInHelp}>
      <summary>{channel ? 'Не приходит код' : 'Не могу войти'}</summary>
      <div className={styles.helpBody}>
        {channel === 'email' ? (
          <p>
            Проверьте адрес и папку «Спам». После окончания таймера можно
            запросить новое письмо.
          </p>
        ) : (
          <p>
            Если СМС задерживается, проверьте номер. Когда таймер закончится,
            можно запросить новый код.
          </p>
        )}
        {!channel && (
          <p>
            Забыли пароль?{' '}
            <Link href="/account/forgot-password">Восстановить доступ</Link>
          </p>
        )}
        <p>
          <strong>Рекомендации не помогли?</strong>
        </p>
        <a
          href="/support?write=1&topic=login"
          target="_blank"
          rel="noopener noreferrer"
        >
          Написать в поддержку
        </a>
        <small>
          Форма откроется в новой вкладке. Ответ можно прочитать по личной
          ссылке после отправки обращения.
        </small>
      </div>
    </details>
  );
}
