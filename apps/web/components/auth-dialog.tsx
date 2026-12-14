'use client';

import {
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import BrandLogo from './brand-logo';
import { X } from 'lucide-react';
import AuthSkyline from './auth-skyline';
import SignInHelp from './sign-in-help';
import SocialSignInOptions from './social-sign-in-options';
import styles from './auth-dialog.module.css';

export const loginTitle = 'Вход или регистрация';
export const publishTitle = 'Войдите, чтобы разместить объявление';

export default function AuthDialog({
  title,
  children,
  onClose,
  onNavigate,
  wide = false,
  inline = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onNavigate?: (href: string) => void;
  wide?: boolean;
  inline?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropPressed = useRef(false);
  useLayoutEffect(() => {
    const node = ref.current!;
    const previousOverflow = document.body.style.overflow;
    const active =
      node.contains(document.activeElement) &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const scrollTop = node.scrollTop;
    if (typeof node.showModal === 'function') {
      // Upgrade the server-rendered, non-modal dialog without replacing its fields.
      if (node.open) node.close();
      node.showModal();
    } else node.open = true;
    document.body.style.overflow = 'hidden';
    if (active) {
      active.focus({ preventScroll: true });
      node.scrollTop = scrollTop;
    } else
      node
        .querySelector<HTMLElement>(
          'select:enabled, input:not([type="hidden"]):enabled',
        )
        ?.focus();
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  function handleLink(event: MouseEvent<HTMLDialogElement>) {
    if (
      !onNavigate ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link =
      event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.origin !== window.location.origin ||
      (link.target && link.target !== '_self') ||
      link.hasAttribute('download')
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onNavigate(link.href);
  }

  const dialog = (
    <dialog
      ref={ref}
      open={inline || undefined}
      className={wide ? styles.dialog + ' ' + styles.wide : styles.dialog}
      aria-label={title}
      onClickCapture={handleLink}
      onKeyDown={(event) => {
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        const dialog = event.currentTarget;
        if (
          !(event.target instanceof HTMLElement) ||
          event.target.closest('dialog') !== dialog
        )
          return;
        const controls = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [tabindex]',
          ),
        ).filter(
          (control) =>
            control.tabIndex >= 0 &&
            !control.matches(':disabled') &&
            !control.closest('[inert]') &&
            !control.closest('details:not([open]) > :not(summary)') &&
            control.getClientRects().length > 0 &&
            getComputedStyle(control).visibility === 'visible',
        );
        const first = controls[0];
        const last = controls.at(-1);
        if (!first || !last) return;
        if (event.shiftKey ? event.target !== first : event.target !== last)
          return;
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }}
      onPointerDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget)
          onClose();
        backdropPressed.current = false;
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className={styles.layout}>
        {wide && (
          <aside className={styles.intro}>
            <div className={styles.introBody}>
              <p>Личный кабинет</p>
              <strong>Мой РАУИ</strong>
              <span>
                Сохраняйте подборки, размещайте объявления и общайтесь с
                клиентами.
              </span>
              <AuthSkyline className={styles.skyline} />
            </div>
          </aside>
        )}
        <div className={styles.content}>
          <div className={styles.brand}>
            <BrandLogo showCaption={false} />
            <button
              className={styles.close}
              type="button"
              aria-label="Закрыть"
              onClick={onClose}
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          {children}
          {wide && <SocialSignInOptions />}
          <SignInHelp />
        </div>
      </div>
    </dialog>
  );
  return inline ? dialog : createPortal(dialog, document.body);
}
