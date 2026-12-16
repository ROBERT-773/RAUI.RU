import { ChevronRight, ContactRound } from 'lucide-react';
import Link from 'next/link';
import styles from './owner-agent-link.module.css';

export default function OwnerAgentLink() {
  return (
    <Link
      href="/account?section=card"
      prefetch={false}
      className={styles.entry}
    >
      <ContactRound aria-hidden="true" size={22} />
      <span>
        <strong>Я также работаю агентом</strong>
        <span>
          Личная карточка, фото и регионы работы. Права владельца сохранятся.
        </span>
      </span>
      <ChevronRight aria-hidden="true" size={18} />
    </Link>
  );
}
