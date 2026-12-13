'use client';

import { ChartNoAxesColumn, X } from 'lucide-react';
import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ListingActivityContent } from './listing-activity';
import { InteractiveListingActivity } from './listing-activity-chart';
import styles from './listing-activity-drawer.module.css';

export default function ListingActivityDrawer({
  listingId,
  title,
  onClose,
}: {
  listingId: string;
  title: string;
  onClose: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const backdropPressed = useRef(false);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const trigger = document.activeElement;
    const root = document.documentElement;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    root.style.overflow = document.body.style.overflow = 'hidden';
    closeButton.current?.focus({ preventScroll: true });

    return () => {
      if (node.open) node.close?.();
      root.style.overflow = previousRootOverflow;
      document.body.style.overflow = previousBodyOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  function dismiss() {
    const node = dialog.current;
    if (!node || node.dataset.closing) return;
    node.dataset.closing = 'true';
    const exit = node.getAnimations?.()[0];
    if (!exit) return onClose();
    // The parent can switch listings while this panel is sliding out.
    const finish = () => {
      if (dialog.current === node) onClose();
    };
    void exit.finished.then(finish, finish);
  }

  return createPortal(
    <dialog
      ref={dialog}
      className={styles.drawer}
      aria-labelledby={id}
      aria-describedby={id + '-subject'}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget) {
          dismiss();
        }
        backdropPressed.current = false;
      }}
    >
      <div className={styles.surface}>
        <div className={styles.heading}>
          <ChartNoAxesColumn size={23} strokeWidth={2.5} aria-hidden="true" />
          <h2 id={id}>Статистика объявления</h2>
          <button
            ref={closeButton}
            className={styles.close}
            type="button"
            aria-label="Закрыть статистику"
            onClick={dismiss}
          >
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.content}>
          <p id={id + '-subject'} className={styles.subject}>
            {title}
          </p>
          <InteractiveListingActivity value>
            <ListingActivityContent key={listingId} listingId={listingId} />
          </InteractiveListingActivity>
          <div className={styles.sources}>
            <h3>Источники переходов</h3>
            <p>
              Для отдельных объявлений источники переходов пока не собираются.
            </p>
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
