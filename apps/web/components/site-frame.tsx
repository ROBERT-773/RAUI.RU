'use client';

import { useSelectedLayoutSegment } from 'next/navigation';
import type { ReactNode } from 'react';
import Link from 'next/link';
import BrandLogo from './brand-logo';
import PublicMobileTabs from './public-mobile-tabs';
import StaffLogout from './staff-logout';
import styles from './staff-overview.module.css';
import '../styles/public-dark.css';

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
        {statisticsChoice}
        {children}
      </>
    );
  }
  if (segment === 'account') {
    return (
      <>
        <div className="account-home-return">
          <a href="/#page-top">
            <span aria-hidden="true">←</span> На главную
          </a>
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
