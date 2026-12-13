import Link from 'next/link';
import { Heart, House, Search, UserRound } from 'lucide-react';
import styles from './public-mobile-tabs.module.css';

const destinations = [
  { href: '/', label: 'Главная', icon: House },
  { href: '/search', label: 'Поиск', icon: Search },
  { href: '/account?tab=favorite', label: 'Избранное', icon: Heart },
  { href: '/account', label: 'Профиль', icon: UserRound },
] as const;

export default function PublicMobileTabs({
  active,
}: {
  active: '/' | '/search' | undefined;
}) {
  return (
    <nav className={styles.nav} aria-label="Нижняя навигация">
      {destinations.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={styles.tab}
          aria-current={active === href ? 'page' : undefined}
        >
          <Icon size={20} aria-hidden="true" />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
