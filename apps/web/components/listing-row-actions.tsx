import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import styles from './cabinet-listings-table.module.css';
import menuStyles from './listing-row-menu.module.css';

const icons = {
  activity: <path d="M3 3v18h18M8 16v-5m5 5V5m5 11V8" />,
  price: <path d="M8 21V4h6a5 5 0 0 1 0 10H5m0 4h10" />,
  copy: <path d="M8 8h12v12H8zM16 8V4H4v12h4" />,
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
  flag: <path d="M5 21V4m0 1h9l-1 3 1 3H5" />,
  renew: <path d="M20 8v5h-5m5 0a8 8 0 1 1-2-6" />,
  publish: <path d="M12 17V4m-5 5 5-5 5 5M5 16v4h14v-4" />,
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
  menu = false,
}: {
  icon: keyof typeof icons;
  title: string;
  name: string;
  disabled: boolean;
  onClick?: () => void;
  href?: string;
  menu?: boolean;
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
      <span className={menu ? undefined : styles.actionLabel}>{title}</span>
    </>
  );
  return href && !disabled ? (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label + ' (в новой вкладке)'}
      title={title + ' (в новой вкладке)'}
      className={menu ? menuStyles.action : undefined}
      data-action={menu ? icon : undefined}
    >
      {graphic}
    </Link>
  ) : (
    <button
      type="button"
      aria-label={label}
      title={title}
      className={menu ? menuStyles.action : undefined}
      data-action={menu ? icon : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {graphic}
    </button>
  );
}

export function ListingRowMenu({
  name,
  triggerId,
  children,
  onOpenChange,
  emphasizeTrigger = false,
}: {
  name: string;
  triggerId?: string;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
  emphasizeTrigger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<HTMLDivElement>(null);
  const id = useId();

  function updateOpen(value: boolean) {
    setOpen(value);
    onOpenChange?.(value);
  }

  function close() {
    const node = dialog.current;
    if (node?.open) {
      if (typeof node.close === 'function') node.close();
      else node.open = false;
    }
    updateOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function show() {
    const node = dialog.current;
    const bounds = trigger.current?.getBoundingClientRect();
    if (!node || !bounds || node.open) return;
    const gap = 8;
    const margin = 12;
    const spaceAbove = bounds.top - gap - margin;
    const spaceBelow = window.innerHeight - bounds.bottom - gap - margin;
    const placement =
      spaceBelow >= 360 ? 'below' : spaceAbove >= 360 ? 'above' : 'center';
    const availableHeight =
      placement === 'above'
        ? spaceAbove
        : placement === 'below'
          ? spaceBelow
          : window.innerHeight - 2 * margin;
    node.dataset.placement = placement;
    node.style.setProperty('--row-menu-max-height', availableHeight + 'px');
    node.style.setProperty(
      '--row-menu-top',
      (placement === 'above' ? bounds.top - gap : bounds.bottom + gap) + 'px',
    );
    node.style.setProperty(
      '--row-menu-right',
      Math.max(margin, window.innerWidth - bounds.right) + 'px',
    );
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    updateOpen(true);
    items.current
      ?.querySelector<HTMLElement>('button:not(:disabled), a[href]')
      ?.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        className={menuStyles.trigger}
        aria-label={'Действия: ' + name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        data-emphasized={emphasizeTrigger || undefined}
        onClick={show}
      >
        <Ellipsis size={22} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        id={id}
        className={menuStyles.dialog}
        aria-label={'Действия: ' + name}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={() => {
          if (open && !dialog.current?.open) updateOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className={menuStyles.header}>
          <strong className={menuStyles.title}>{name}</strong>
          <button
            type="button"
            className={menuStyles.close}
            aria-label="Закрыть меню"
            onClick={close}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div
          ref={items}
          className={menuStyles.items}
          onClickCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest('button:not(:disabled), a[href]')
            ) {
              close();
            }
          }}
        >
          {children}
        </div>
      </dialog>
    </>
  );
}
