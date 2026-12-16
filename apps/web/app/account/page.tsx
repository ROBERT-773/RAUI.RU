import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { AccountEntryGate } from '../../components/account-document-gate';
import { parseAccountTab } from '../../lib/account-tabs';
import AccountPageEntry from '../../components/account-page-entry';
import { signInCapabilities } from '../../lib/sign-in-capabilities';
export const metadata: Metadata = {
  title: 'Аккаунт — RAUI.RU',
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    action?: string | string[];
    thread?: string | string[];
    tab?: string | string[];
    direction?: string | string[];
    section?: string | string[];
    social?: string | string[];
  }>;
}) {
  const [
    { action, tab, section, direction, thread, social },
    channels,
    request,
    jar,
  ] = await Promise.all([
    searchParams,
    signInCapabilities(),
    headers(),
    cookies(),
  ]);
  if (action === 'recover') redirect('/account/forgot-password');
  // Only a fresh document request can vouch for a missing session cookie.
  // Never reuse a possibly stale layout or a prefetched route as proof.
  const previewRegistration =
    action === 'register' &&
    !social &&
    !jar.has('raui_session') &&
    request.get('sec-fetch-dest') === 'document' &&
    !request.has('rsc');
  const initialTab = parseAccountTab(tab);
  const agentSection =
    section === 'work' ||
    section === 'card' ||
    section === 'clients' ||
    section === 'organizations' ||
    section === 'feeds' ||
    section === 'wallet'
      ? section
      : undefined;
  const deskPage =
    section === 'company' ||
    section === 'team' ||
    section === 'clients' ||
    section === 'wallet' ||
    section === 'activity' ||
    section === 'projects' ||
    section === 'organizations' ||
    section === 'analytics'
      ? section
      : section === 'contacts'
        ? 'contact'
        : tab
          ? 'activity'
          : 'home';
  const initialThread =
    typeof thread === 'string' &&
    /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(thread)
      ? thread
      : '';
  const initialIncoming = initialTab === 'messages' && direction === 'incoming';
  return (
    <AccountEntryGate
      key={previewRegistration ? 'registration' : 'account'}
      previewRegistration={previewRegistration}
    >
      <main id="content" className="account-page">
        <AccountPageEntry
          key={[
            initialTab,
            initialIncoming,
            deskPage,
            agentSection,
            initialThread,
            action,
            social,
          ].join('-')}
          initialContacts={section === 'contacts'}
          {...(agentSection && { agentSection })}
          deskPage={deskPage}
          initialThread={initialThread}
          initialTab={initialTab}
          initialIncoming={initialIncoming}
          {...channels}
          initialRegister={action === 'register'}
          inlineDialog={previewRegistration}
          {...((social === 'profile-ready' || social === 'failed') && {
            socialStatus: social,
          })}
          openInventory={action === 'listings'}
          continueListing={action === 'publish'}
          continueFeedback={action === 'feedback'}
        />
      </main>
    </AccountEntryGate>
  );
}
