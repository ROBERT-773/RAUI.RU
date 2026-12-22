'use client';

import * as DrawerPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
} from 'motion/react';
import {
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import styles from './drawer.module.css';

type DrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  appearance?: 'navy';
  closeLabel?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  returnFocus?: RefObject<HTMLElement | null>;
};

const sheetQuery = '(max-width: 760px)';
function subscribeToSheet(callback: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(sheetQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}
const isSheetViewport = () => window.matchMedia?.(sheetQuery).matches ?? false;
const desktopViewport = () => false;

export function useMobileCabinetViewport() {
  return useSyncExternalStore(
    subscribeToSheet,
    isSheetViewport,
    desktopViewport,
  );
}

export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  busy = false,
  appearance,
  closeLabel,
  initialFocus,
  returnFocus,
}: DrawerProps) {
  const fallbackFocus = useRef<HTMLButtonElement>(null);
  const suppressClick = useRef(false);
  const instructionsId = useId();
  const dragControls = useDragControls();
  const reducedMotion = useReducedMotion();
  const sheet = useMobileCabinetViewport();
  const direction = sheet ? 'y' : 'x';
  const closed = sheet
    ? { x: 0, y: '100%', opacity: 0 }
    : { x: '100%', y: 0, opacity: 0 };
  const slideTransition = {
    duration: reducedMotion ? 0 : 0.24,
    ease: [0.24, 0.72, 0.22, 1] as const,
  };

  return (
    <DrawerPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (next || !busy) onOpenChange(next);
      }}
    >
      <AnimatePresence>
        {open && (
          <DrawerPrimitive.Portal key="drawer" forceMount>
            <DrawerPrimitive.Overlay forceMount asChild>
              <motion.div
                className={styles.overlay}
                data-appearance={appearance}
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2 }}
              />
            </DrawerPrimitive.Overlay>
            <DrawerPrimitive.Content
              forceMount
              asChild
              {...(!description && { 'aria-describedby': undefined })}
              onOpenAutoFocus={(event) => {
                const target = initialFocus?.current ?? fallbackFocus.current;
                if (!target) return;
                event.preventDefault();
                target.focus({ preventScroll: true });
              }}
              onCloseAutoFocus={(event) => {
                const target = returnFocus?.current;
                if (!target?.isConnected) return;
                event.preventDefault();
                target.focus({ preventScroll: true });
              }}
              onEscapeKeyDown={(event) => {
                if (busy) event.preventDefault();
              }}
              onPointerDownOutside={(event) => {
                if (busy) event.preventDefault();
              }}
            >
              <motion.div
                className={styles.panel}
                data-slot="drawer"
                data-position={sheet ? 'bottom' : 'right'}
                data-appearance={appearance}
                initial={reducedMotion ? false : closed}
                animate={{ x: 0, y: 0, opacity: 1 }}
                exit={closed}
                transition={slideTransition}
                drag={busy ? false : direction}
                dragListener={false}
                dragControls={dragControls}
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                dragElastic={
                  sheet ? { top: 0, bottom: 0.75 } : { left: 0, right: 0.75 }
                }
                dragMomentum={false}
                onDragStart={() => {
                  suppressClick.current = true;
                }}
                onDragEnd={(_, { offset, velocity }) => {
                  if (busy) return;
                  const distance = offset[direction];
                  if (
                    distance >= 90 ||
                    (distance >= 24 && velocity[direction] >= 500)
                  )
                    onOpenChange(false);
                }}
              >
                <div className={styles.header}>
                  <div className={styles.heading}>
                    <DrawerPrimitive.Title>{title}</DrawerPrimitive.Title>
                    {description && (
                      <DrawerPrimitive.Description>
                        {description}
                      </DrawerPrimitive.Description>
                    )}
                  </div>
                  {closeLabel && (
                    <DrawerPrimitive.Close
                      className={styles.close}
                      type="button"
                      aria-label={closeLabel}
                      disabled={busy}
                    >
                      <X size={22} aria-hidden="true" />
                    </DrawerPrimitive.Close>
                  )}
                </div>
                <div className={styles.body} data-raui-scroll>
                  {children}
                </div>
                {footer && <div className={styles.footer}>{footer}</div>}
                <DrawerPrimitive.Close asChild>
                  <button
                    ref={fallbackFocus}
                    className={styles.handle}
                    type="button"
                    aria-label="Закрыть панель"
                    aria-describedby={instructionsId}
                    disabled={busy}
                    onPointerDown={(event) => {
                      if (event.button === 0) {
                        suppressClick.current = false;
                        dragControls.start(event);
                      }
                    }}
                    onClick={(event) => {
                      if (event.detail > 0 && suppressClick.current)
                        event.preventDefault();
                    }}
                  >
                    <span />
                  </button>
                </DrawerPrimitive.Close>
                <span id={instructionsId} className="tw:sr-only">
                  {sheet ? 'Потяните вниз' : 'Потяните вправо'} или нажмите,
                  чтобы закрыть панель.
                </span>
              </motion.div>
            </DrawerPrimitive.Content>
          </DrawerPrimitive.Portal>
        )}
      </AnimatePresence>
    </DrawerPrimitive.Root>
  );
}
