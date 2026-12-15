import type { Metadata } from 'next';
import PasswordRecovery from '../../../components/password-recovery';
import styles from '../../../components/auth-dialog.module.css';
export const metadata: Metadata = {
  title: 'Новый пароль — RAUI.RU',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default function Page() {
  return (
    <main id="content" className={styles.resetPage}>
      <PasswordRecovery confirm />
    </main>
  );
}
