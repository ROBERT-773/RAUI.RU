'use client';

import { usePathname, useSelectedLayoutSegment } from 'next/navigation';
import type { ReactNode } from 'react';
import Link from 'next/link';
import BrandLogo from './brand-logo';
import Breadcrumbs from './breadcrumbs';
import PublicMobileTabs from './public-mobile-tabs';
import StaffLogout from './staff-logout';
import styles from './staff-overview.module.css';
import '../styles/public-dark.css';

const workspacePages: Record<string, string> = {
  '/account': 'Личный кабинет',
  '/account/accept-invitation': 'Приглашение в агентство',
  '/account/forgot-password': 'Восстановить пароль',
  '/account/reset-password': 'Новый пароль',
  '/account/verify-email': 'Подтверждение почты',
  '/account/listings': 'Мои объявления',
  '/account/listings/new': 'Новое объявление',
  '/admin': 'Управление сайтом',
  '/admin/audit': 'Журнал действий',
  '/admin/feedback': 'Предложения о портале',
  '/admin/feeds': 'Автопубликация из XML',
  '/admin/message-reports': 'Жалобы на сообщения',
  '/admin/moderation': 'Модерация',
  '/admin/operations': 'Состояние сайта',
  '/admin/registration-approvals': 'Заявки на регистрацию',
  '/admin/search': 'Поиск пользователей и объявлений',
  '/admin/staff': 'Права сотрудников',
  '/admin/support': 'Обращения в поддержку',
};

function WorkspaceBreadcrumbs() {
  const path = usePathname();
  const items = [{ label: 'На главную', href: '/#page-top' }];
  let href = '';
  for (const segment of path.split('/').filter(Boolean)) {
    href += '/' + segment;
    const label = workspacePages[href];
    if (label) items.push({ label, href });
  }
  return <Breadcrumbs items={items} />;
}

export default function SiteFrame({
  header,
  footer,
  homeFooter,
  children,
}: {
  header: ReactNode;
  footer: ReactNode;
  homeFooter?: ReactNode;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  const path = usePathname();
  if (path === '/admin/preview') return children;
  const statisticsChoice = <div id="visitor-statistics-choice-slot" />;
  if (segment === 'admin') {
    return (
      <>
        <header className={styles.header}>
          <Link href="/admin" aria-label="РАУИ — служебный кабинет">
            <BrandLogo />
          </Link>
          <nav aria-label="Навигация сотрудника">
            <Link href="/admin">Обзор</Link>
            <Link href="/">На сайт</Link>
            <StaffLogout />
          </nav>
        </header>
        <div className="staff-breadcrumbs">
          <WorkspaceBreadcrumbs />
        </div>
        {statisticsChoice}
        {children}
      </>
    );
  }
  if (segment === 'account') {
    return (
      <>
        <div className="account-home-return">
          <WorkspaceBreadcrumbs />
        </div>
        {statisticsChoice}
        {children}
      </>
    );
  }
  return (
    <>
      {header}
      {statisticsChoice}
      {children}
      {segment === null ? (homeFooter ?? footer) : footer}
      <PublicMobileTabs
        active={
          segment === null ? '/' : segment === 'search' ? '/search' : undefined
        }
      />
    </>
  );
}
