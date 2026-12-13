'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Info } from 'lucide-react';
import { createPortal } from 'react-dom';
import styles from './agent-desk.module.css';

export default function DeskHelp({
  label,
  text,
  hoverRow = false,
}: {
  label: string;
  text: string;
  hoverRow?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<'closed' | 'hint' | 'pinned'>('closed');
  const open = mode !== 'closed';
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function cancelClose() {
    clearTimeout(timer.current);
  }
  const hoverEnd = useCallback(() => {
    cancelClose();
    timer.current = setTimeout(() => {
      if (!trigger.current?.matches(':focus-visible'))
        setMode((current) => (current === 'hint' ? 'closed' : current));
    }, 140);
  }, []);
  useEffect(() => {
    const area = hoverRow
      ? trigger.current?.parentElement?.parentElement
      : trigger.current?.parentElement;
    if (!area) return;
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      cancelClose();
      setMode((current) => (current === 'closed' ? 'hint' : current));
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') hoverEnd();
    };
    area.addEventListener('pointerenter', enter);
    area.addEventListener('pointerleave', leave);
    return () => {
      cancelClose();
      area.removeEventListener('pointerenter', enter);
      area.removeEventListener('pointerleave', leave);
    };
  }, [hoverRow, hoverEnd]);
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      if (!trigger.current || !bubble.current) return;
      const at = trigger.current.getBoundingClientRect();
      const box = bubble.current.getBoundingClientRect();
      const left = Math.max(
        8,
        Math.min(
          at.left + at.width / 2 - box.width / 2,
          window.innerWidth - box.width - 8,
        ),
      );
      const top =
        at.bottom + box.height + 8 <= window.innerHeight
          ? at.bottom + 4
          : Math.max(8, at.top - box.height - 4);
      Object.assign(bubble.current.style, {
        left: left + 'px',
        top: top + 'px',
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, text]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const node = event.target as Node;
      if (!trigger.current?.contains(node) && !bubble.current?.contains(node))
        setMode('closed');
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMode('closed');
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <span className={styles.help}>
      <button
        ref={trigger}
        type="button"
        className={styles.helpButton}
        aria-label={'Подсказка: ' + label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={() =>
          setMode((current) => (current === 'closed' ? 'hint' : current))
        }
        onBlur={() => setMode('closed')}
        onClick={(event) => {
          event.stopPropagation();
          setMode((current) => (current === 'pinned' ? 'closed' : 'pinned'));
        }}
      >
        <Info aria-hidden="true" size={16} strokeWidth={1.7} />
      </button>
      {open &&
        createPortal(
          <span
            ref={bubble}
            role="tooltip"
            id={id}
            className={styles.bubble}
            onPointerEnter={cancelClose}
            onPointerLeave={hoverEnd}
          >
            {text}
          </span>,
          document.body,
        )}
    </span>
  );
}
