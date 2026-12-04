import type { Metadata } from 'next';
import ConfirmEmail from '../../../components/confirm-email';

export const metadata: Metadata = {
  title: 'Подтверждение email — РАУИ',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default function Page() {
  return (
    <main id="content">
      <ConfirmEmail />
    </main>
  );
}
