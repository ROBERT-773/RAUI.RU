import type { Metadata } from 'next';
import OrganizationEmailAcceptance from '../../../components/organization-email-acceptance';
import { signInCapabilities } from '../../../lib/sign-in-capabilities';

export const metadata: Metadata = {
  title: 'Приглашение в агентство — РАУИ',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page() {
  const channels = await signInCapabilities();
  return (
    <main id="content" className="account-page">
      <OrganizationEmailAcceptance {...channels} />
    </main>
  );
}
