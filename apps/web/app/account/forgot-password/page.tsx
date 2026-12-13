import type { Metadata } from 'next';
import RecoveryWizard from '../../../components/recovery-wizard';
import { signInCapabilities } from '../../../lib/sign-in-capabilities';
export const metadata: Metadata = {
  title: 'Восстановить пароль — RAUI.RU',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const [params, channels] = await Promise.all([
    searchParams,
    signInCapabilities('recovery'),
  ]);
  return (
    <main id="content">
      <RecoveryWizard {...channels} preferLink={params.mode === 'password'} />
    </main>
  );
}
