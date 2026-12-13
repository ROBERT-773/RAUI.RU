'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export default function CompactNavigation({
  children,
}: {
  children: ReactNode;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    const details = menu.current!;
    function outside(event: PointerEvent | FocusEvent) {
      if (
        details.open &&
        event.target instanceof Element &&
        !details.contains(event.target) &&
        !event.target.closest('dialog[open]')
      ) {
        details.open = false;
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, []);

  return (
    <details
      ref={menu}
      className="compact-navigation"
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          event.currentTarget.contains(event.target as Node)
        ) {
          event.currentTarget.open = false;
          trigger.current?.focus();
        }
      }}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const link = target.closest('a');
        if (
          link &&
          event.currentTarget.contains(link) &&
          !link.hasAttribute('aria-haspopup') &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.currentTarget.open = false;
          trigger.current?.focus();
        }
      }}
    >
      <summary ref={trigger}>
        <span aria-hidden="true" className="compact-menu-icon" />
        Меню
      </summary>
      <div className="compact-menu-panel">{children}</div>
    </details>
  );
}
