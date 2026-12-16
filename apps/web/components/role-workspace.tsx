'use client';

import Link from 'next/link';
import type { ReactNode, RefCallback } from 'react';
import { accountTabs, type AccountTab } from '../lib/account-tabs';
import {
  canReadAccountTab,
  workspaceTitles,
  type WorkspaceRole,
} from '../lib/account-workspace';
import type { AccountUser } from './account';
import AgencyPublicProfiles from './agency-public-profiles';
import ListingSummary from './listing-summary';
import OrganizationInvitations, {
  InvitationCode,
} from './organization-invitations';
import OwnerHomeListings from './owner-home-listings';
import PartnerDesk, { deskPageLabel, type DeskPage } from './partner-desk';

type Role = Exclude<WorkspaceRole, 'agent'>;
export default function RoleWorkspace({
  role,
  user,
  page,
  tab,
  profile,
  collection,
  logout,
  staff,
  notice,
  canPublish,
  verified,
  continueListing,
  onContacts,
  onTab,
  headingRef,
  onboarding,
  children,
}: {
  role: Role;
  user: AccountUser;
  page: DeskPage;
  tab: AccountTab;
  profile: ReactNode;
  onboarding: ReactNode;
  children?: ReactNode;
  collection: ReactNode;
  logout: ReactNode;
  staff: ReactNode;
  notice: string;
  canPublish: boolean;
  verified: boolean;
  continueListing: boolean;
  onContacts: () => void;
  onTab: (tab: AccountTab) => void;
  headingRef: RefCallback<HTMLHeadingElement>;
}) {
  const access = user.registration_approval_state ?? 'approved';
  const approved = access === 'approved';
  const rejected = access === 'rejected';
  const home = page === 'home';
  const roleTitle = workspaceTitles[role];
  const tabTitle = accountTabs.find(([key]) => key === tab)?.[1] ?? 'Личное';
  const heading = home
    ? roleTitle
    : page === 'activity'
      ? tabTitle
      : deskPageLabel(page, role);
  const seller = role !== 'buyer';
  const unavailable = 'Раздел откроется после одобрения регистрации.';
  const developerView =
    role !== 'developer'
      ? undefined
      : home || page === 'projects'
        ? 'projects'
        : page === 'company' || page === 'team' || page === 'analytics'
          ? page
          : undefined;
  const company =
    role === 'agency' && (home || page === 'company' || page === 'team');
  return (
    <PartnerDesk
      role={role}
      access={access}
      name={user.display_name}
      userId={user.id}
      heading={heading}
      headingRef={headingRef}
      page={page}
      activeTab={tab}
      logout={logout}
      canPost={approved && seller && canPublish}
      {...(!children && { onTab })}
    >
      {home && onboarding}
      {notice && <p role="status">{notice}</p>}
      {children ?? (
        <>
          {access === 'pending' && (
            <p role="status">
              {role === 'buyer'
                ? 'Регистрация на проверке. Можно искать жильё и читать свои подборки. Изменение подборок и переписка откроются после одобрения.'
                : 'Регистрация на проверке. Свои объявления можно смотреть сейчас. Редактирование и публикация откроются после одобрения.'}
            </p>
          )}
          {rejected && (
            <p role="status">
              Регистрация отклонена.{' '}
              {user.registration_approval_reason ??
                'Подробности доступны в профиле.'}
            </p>
          )}
          {home && role === 'owner' && !rejected && (
            <>
              <OwnerHomeListings
                key={user.id}
                canEdit={approved && canPublish}
              />
              <section className="panel" aria-labelledby="owner-home-settings">
                <h2 id="owner-home-settings">Настройки аккаунта</h2>
                <Link href="/account?section=contacts">
                  Телефон, почта и настройки входа
                </Link>
              </section>
            </>
          )}
          {home && role === 'buyer' && !rejected && (
            <section aria-label="Поиск недвижимости">
              <h2>Поиск недвижимости</h2>
              <Link href="/search">Открыть каталог недвижимости</Link>
            </section>
          )}
          {((home && role === 'buyer') || page === 'activity') &&
            canReadAccountTab(role, access, tab) && (
              <section aria-label={tabTitle}>
                {home && <h2>{tabTitle}</h2>}
                {collection}
              </section>
            )}
          {page === 'activity' &&
            !canReadAccountTab(role, access, tab) &&
            !rejected && <p>{unavailable}</p>}
          {developerView &&
            (approved ? (
              <AgencyPublicProfiles
                key={`${user.id}-${developerView}`}
                view={developerView}
                userId={user.id}
                kind="developer"
                canCreate={developerView === 'company'}
                canList={false}
                canCreateDeveloperProject={verified}
                onVerifyContacts={verified ? undefined : onContacts}
              />
            ) : (
              !rejected &&
              (developerView === 'projects' ? (
                <section aria-label="Проекты застройщика">
                  <h2>Доступ к проектам</h2>
                  <p>
                    Жилые комплексы, корпуса и помещения вашей организации
                    станут доступны после одобрения регистрации.
                  </p>
                </section>
              ) : (
                <p>{unavailable}</p>
              ))
            ))}
          {company && !rejected && (
            <section
              aria-label={page === 'team' ? 'Сотрудники' : 'Моя компания'}
            >
              <h2>{page === 'team' ? 'Сотрудники' : 'Моя компания'}</h2>
              <p>
                Карточка компании, офисы и сотрудники станут доступны после
                одобрения регистрации.
              </p>
              {home && (
                <Link href="/account?section=team">Перейти к команде</Link>
              )}
            </section>
          )}
          {((home && role === 'agency') ||
            (page === 'analytics' && role === 'owner')) &&
            !rejected && <ListingSummary key={user.id} />}
          {home && continueListing && approved && seller && (
            <p>
              {canPublish ? (
                <Link href="/account/listings/new">
                  Продолжить подачу объявления
                </Link>
              ) : (
                <button type="button" onClick={onContacts}>
                  Подтвердить контакты для подачи
                </button>
              )}
            </p>
          )}
          {page === 'organizations' && role === 'buyer' && approved && (
            <>
              {user.id && <InvitationCode userId={user.id} />}
              <OrganizationInvitations />
            </>
          )}
          {page === 'organizations' &&
            seller &&
            (approved ? (
              <AgencyPublicProfiles
                key={user.id}
                userId={user.id}
                kind={role === 'developer' ? 'developer' : 'agency'}
                canList={false}
                canCreate={role === 'developer'}
                canCreateDeveloperProject={role === 'developer' && verified}
                onVerifyContacts={verified ? undefined : onContacts}
              />
            ) : (
              !rejected && <p>{unavailable}</p>
            ))}
          {page === 'contact' && (
            <section>
              {user.public_id && <p>ID аккаунта: {user.public_id}</p>}
              {profile}
            </section>
          )}
          {access === 'pending' &&
            !home &&
            !developerView &&
            ![
              'activity',
              'contact',
              'projects',
              'company',
              'team',
              'organizations',
            ].includes(page) && <p>{unavailable}</p>}
        </>
      )}
      {staff}
    </PartnerDesk>
  );
}
