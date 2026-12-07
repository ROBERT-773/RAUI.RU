import Link from 'next/link';
import styles from './cabinet-listings-table.module.css';

const icons = {
  promote: <path d="M12 3 10 9l-6 2 6 2 2 6 2-6 6-2-6-2-2-6Z" />,
  edit: (
    <>
      <path d="m14 5 5 5M4 20l5-1 12-12a2 2 0 0 0-5-5L4 14z" />
    </>
  ),
  pause: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </>
  ),
  archive: (
    <>
      <path d="M4 8v12h16V8M3 4h18v4H3zM9 12h6" />
    </>
  ),
  open: (
    <>
      <path d="M14 3h7v7m0-7L10 14M10 5H4v15h15v-6" />
    </>
  ),
  remove: (
    <>
      <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
    </>
  ),
};

export function RowAction({
  icon,
  title,
  name,
  disabled,
  onClick,
  href,
}: {
  icon: keyof typeof icons;
  title: string;
  name: string;
  disabled: boolean;
  onClick?: () => void;
  href?: string;
}) {
  const label = title + ': ' + name;
  const graphic = (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {icons[icon]}
      </svg>
      <span className={styles.actionLabel}>{title}</span>
    </>
  );
  return href && !disabled ? (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label + ' (в новой вкладке)'}
      title={title + ' (в новой вкладке)'}
    >
      {graphic}
    </Link>
  ) : (
    <button
      type="button"
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {graphic}
    </button>
  );
}
