'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode, type RefCallback } from 'react';
import { accountTabs, type AccountTab } from '../lib/account-tabs';
import type { AccountUser } from './account';
import AccountWallet from './account-wallet';
import AgencyPublicProfiles from './agency-public-profiles';
import AgentPersonalStats from './agent-personal-stats';
import { AccountDashboard } from './cabinet-dashboard';
import AgentPublicProfile from './agent-public-profile';
import PartnerClients from './partner-clients';
import PartnerDesk, { deskPages, type DeskPage } from './partner-desk';
import ProfessionalFeedLinks from './professional-feed-links';
import ProfileProgress from './profile-progress';

export type AgentSection =
  'work' | 'card' | 'organizations' | 'feeds' | 'clients' | 'wallet';

function legacySection(): 'organizations' | 'card' | null {
  const hash = window.location.hash;
  if (hash === '#agencies') return 'organizations';
  if (
    ['#agent-tools', '#personal-editor', '#agent-photo'].includes(hash) ||
    hash.startsWith('#profile-')
  )
    return 'card';
  return null;
}

interface Props {
  user: AccountUser;
  page: DeskPage | 'work';
  tab: AccountTab;
  verified: boolean;
  listingReady: boolean;
  contactForm: ReactNode;
  onboarding: ReactNode;
  suggestedPhoto?: boolean | undefined;
  collection: ReactNode;
  logout: ReactNode;
  staff: ReactNode;
  notice: string;
  continueListing: boolean;
  onVerify: () => void;
  headingRef: RefCallback<HTMLHeadingElement>;
}

export default function AgentDesk({
  user,
  page,
  tab,
  verified,
  listingReady,
  contactForm,
  collection,
  logout,
  staff,
  notice,
  continueListing,
  onVerify,
  headingRef,
  onboarding,
  suggestedPhoto,
}: Props) {
  const [legacy, setLegacy] = useState<ReturnType<typeof legacySection>>(null);
  useEffect(() => {
    const update = () => setLegacy(legacySection());
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [page]);
  const current =
    legacy ??
    (page === 'work'
      ? 'home'
      : page === 'company' || page === 'team'
        ? 'organizations'
        : page);
  const title =
    current === 'home'
      ? 'Кабинет риелтора'
      : current === 'contact'
        ? 'Профиль и контакты'
        : current === 'activity'
          ? (accountTabs.find(([key]) => key === tab)?.[1] ?? 'Личное')
          : deskPages[current];
  const access = user.registration_approval_state ?? 'approved';
  const approved = access === 'approved';
  const canEditCard = access !== 'rejected';
  const canReadOwn = access !== 'rejected' && user.documentsAccepted !== false;
  const dashboard = current === 'home' && approved && canReadOwn;
  const contactTarget = !user.email_verified_at
    ? 'verify-email'
    : user.listing_contact_ready === false
      ? 'additional-contact-phone'
      : 'verify-primary-phone';
  const contactLabel =
    contactTarget === 'verify-email'
      ? 'Подтвердить почту'
      : contactTarget === 'additional-contact-phone'
        ? 'Добавить контактный номер'
        : 'Подтвердить телефон';

  return (
    <PartnerDesk
      name={user.display_name}
      userId={user.id}
      page={current}
      heading={title}
      headingRef={headingRef}
      role="agent"
      access={access}
      canPost={approved && listingReady}
      activeTab={tab}
      logout={logout}
    >
      {current === 'home' && onboarding}
      {notice && <p role="status">{notice}</p>}
      {!approved && (
        <p role="status">
          {access === 'pending'
            ? 'Регистрация на проверке. Свои объекты и статистику можно смотреть сейчас. Размещение и работа с клиентами откроются после одобрения. Заполнение карточки не влияет на одобрение.'
            : 'Регистрация отклонена. Подробности доступны в профиле.'}
        </p>
      )}
      {dashboard && (
        <AccountDashboard
          role="agent"
          userId={user.id}
          canPost={listingReady}
        />
      )}
      {!dashboard &&
        canReadOwn &&
        (current === 'home' || current === 'analytics') && (
          <AgentPersonalStats detailed={current === 'analytics'} />
        )}
      {approved && current === 'home' && (!listingReady || continueListing) && (
        <section aria-label="Контакты для публикации">
          {listingReady ? (
            <Link href="/account/listings/new">
              Продолжить подачу объявления
            </Link>
          ) : (
            <>
              <h2>Контакты для публикации</h2>
              {contactTarget === 'additional-contact-phone' && (
                <p>
                  Сохраните номер для связи по объявлениям. СМС для этого не
                  требуется.
                </p>
              )}
              <Link href={'/account?section=contacts#' + contactTarget}>
                {contactLabel}
              </Link>
            </>
          )}
        </section>
      )}
      {current === 'home' && canEditCard && (
        <ProfileProgress
          contacts={user}
          agentName={user.display_name}
          privateSetup={!approved}
        />
      )}
      {current === 'card' && canEditCard && (
        <section>
          <AgentPublicProfile
            expanded
            initialName={user.display_name}
            initialFamilyName={user.family_name}
            initialPatronymic={user.patronymic}
            suggestedPhoto={suggestedPhoto}
            privateSetup={!approved}
          />
        </section>
      )}
      {current === 'contact' && <section>{contactForm}</section>}
      {!approved &&
        current !== 'contact' &&
        current !== 'home' &&
        !(current === 'analytics' && canReadOwn) &&
        (current !== 'card' || !canEditCard) && (
          <p>
            <Link href="/account?section=contacts">
              Открыть профиль и контакты
            </Link>
          </p>
        )}
      {approved && current === 'activity' && <section>{collection}</section>}
      {approved && current === 'clients' && <PartnerClients />}
      {approved && current === 'wallet' && <AccountWallet />}
      {approved && current === 'feeds' && (
        <section>
          <ProfessionalFeedLinks
            onVerifyContacts={verified ? undefined : onVerify}
          />
        </section>
      )}
      {approved && current === 'organizations' && (
        <AgencyPublicProfiles
          userId={user.id}
          kind="agency"
          canList
          canCreate={false}
          canCreateDeveloperProject={verified}
          showCompanyProfile={false}
          onVerifyContacts={verified ? undefined : onVerify}
        />
      )}
      {staff}
    </PartnerDesk>
  );
}
