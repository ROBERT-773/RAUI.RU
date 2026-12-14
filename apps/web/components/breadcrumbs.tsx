import Link from 'next/link';
import { House } from 'lucide-react';
import styles from './breadcrumbs.module.css';

type Crumb = { label: string; href: string };

export function PageBreadcrumbs({
  title,
  parents = [],
}: {
  title: string;
  parents?: readonly Crumb[];
}) {
  return (
    <Breadcrumbs
      items={[
        { label: 'Главная', href: '/' },
        ...parents,
        { label: title, href: '' },
      ]}
    />
  );
}

export default function Breadcrumbs({ items }: { items: readonly Crumb[] }) {
  return (
    <nav className={styles.breadcrumbs} aria-label="Хлебные крошки">
      <ol itemScope itemType="https://schema.org/BreadcrumbList">
        {items.map(({ label, href }, index) => (
          <li
            key={href}
            itemProp="itemListElement"
            itemScope
            itemType="https://schema.org/ListItem"
          >
            {index === items.length - 1 ? (
              <span aria-current="page" itemProp="name">
                {label}
              </span>
            ) : (
              <Link itemProp="item" href={href}>
                {index === 0 && (href === '/' || href === '/#page-top') && (
                  <House size={16} strokeWidth={1.8} aria-hidden="true" />
                )}
                <span itemProp="name">{label}</span>
              </Link>
            )}
            <meta itemProp="position" content={String(index + 1)} />
          </li>
        ))}
      </ol>
    </nav>
  );
}
