import Link from 'next/link';
import { Heart, House, Search, UserRound } from 'lucide-react';
import { AccountEntryLink } from './account-entry-link';
import styles from './public-mobile-tabs.module.css';

const destinations = [
  { href: '/', label: 'Главная', icon: House },
  { href: '/search', label: 'Поиск', icon: Search },
  { href: '/account?tab=favorite', label: 'Избранное', icon: Heart },
  { href: '/account', label: 'Профиль', icon: UserRound },
] as const;

export default function PublicMobileTabs({
  active,
  signedIn,
}: {
  active: '/' | '/search' | undefined;
  signedIn: boolean;
}) {
  return (
    <nav className={styles.nav} aria-label="Нижняя навигация">
      {destinations.map(({ href, label, icon: Icon }) => {
        const Destination =
          !signedIn && href.startsWith('/account') ? AccountEntryLink : Link;
        return (
          <Destination
            key={href}
            href={href}
            className={styles.tab}
            aria-current={active === href ? 'page' : undefined}
          >
            <Icon size={20} aria-hidden="true" />
            <span>{label}</span>
          </Destination>
        );
      })}
    </nav>
  );
}
