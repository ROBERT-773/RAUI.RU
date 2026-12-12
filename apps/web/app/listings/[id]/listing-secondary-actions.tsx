'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ListingCollectionActions } from '../../../components/detail-actions';
import ListingComplaintLink from '../../../components/listing-complaint-link';
import { ListingLocationPanel } from '../../../components/listing-location-map';
import MapIcon from '../../../components/map-icon';
import styles from './listing-summary.module.css';

const compactViewport = '(max-width: 51.999rem)';
const mapId = 'object-map';

export default function ListingSecondaryActions({
  listingId,
  shareUrl,
  point,
  initiallyOpen = false,
  canComplain,
}: {
  listingId: string;
  shareUrl: string;
  point?: { latitude: number; longitude: number } | undefined;
  initiallyOpen?: boolean;
  canComplain: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(initiallyOpen);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareResult, setShareResult] = useState<'copied' | 'manual' | null>(
    null,
  );
  const menuId = useId();
  const shareId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const shareMenu = useRef<HTMLDivElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const mapContainer = useRef<HTMLDivElement>(null);
  const focusMap = useRef(false);
  const mapLabel = mapOpen ? 'Скрыть карту' : 'Показать на карте';
  const encodedLink = encodeURIComponent(shareUrl);

  useEffect(() => {
    if (!mapOpen || !focusMap.current) return;
    focusMap.current = false;
    const region = mapContainer.current?.querySelector<HTMLElement>('section');
    region?.focus({ preventScroll: true });
    region?.scrollIntoView?.({ block: 'nearest' });
  }, [mapOpen]);

  useEffect(() => {
    if (!shareOpen) return;
    function dismiss(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        !shareMenu.current?.contains(target) &&
        !shareButton.current?.contains(target)
      )
        setShareOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [shareOpen]);

  useEffect(() => {
    if (shareOpen && shareResult === 'manual') shareInput.current?.focus();
  }, [shareOpen, shareResult]);

  async function copyListingLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareResult('copied');
    } catch {
      setShareResult('manual');
    }
  }

  async function shareWithDevice() {
    try {
      await navigator.share({ url: shareUrl });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      await copyListingLink();
    }
  }

  return (
    <>
      <div
        className={styles.secondaryActions}
        onKeyDown={(event) => {
          if (shareOpen && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            setShareOpen(false);
            shareButton.current?.focus();
            return;
          }
          if (
            event.key !== 'Escape' ||
            !menuOpen ||
            event.defaultPrevented ||
            !(event.target instanceof Node) ||
            !event.currentTarget.contains(event.target) ||
            !window.matchMedia?.(compactViewport).matches
          )
            return;
          event.preventDefault();
          setMenuOpen(false);
          menuButton.current?.focus();
        }}
      >
        <button
          type="button"
          ref={menuButton}
          className={styles.secondaryToggle}
          aria-label="Действия"
          title="Действия"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          onClick={() => {
            setShareOpen(false);
            setMenuOpen(!menuOpen);
          }}
        >
          <span className={styles.secondaryToggleLabel}>Действия</span>
          <span aria-hidden="true">⋯</span>
        </button>
        <button
          ref={shareButton}
          type="button"
          className={styles.shareButton}
          aria-label="Поделиться объявлением"
          title="Поделиться"
          aria-controls={shareId}
          aria-expanded={shareOpen}
          onClick={() => {
            setMenuOpen(false);
            setShareResult(null);
            if (!shareOpen) shareButton.current?.focus({ preventScroll: true });
            setShareOpen(!shareOpen);
          }}
        >
          <MapIcon name="share" />
        </button>
        <div
          id={shareId}
          ref={shareMenu}
          role="group"
          aria-label="Способы поделиться объявлением"
          hidden={!shareOpen}
          className={styles.shareOptions}
        >
          <button type="button" onClick={() => void copyListingLink()}>
            Скопировать ссылку
          </button>
          <a
            href={'https://vk.com/share.php?url=' + encodedLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            ВКонтакте
          </a>
          <a
            href={'https://connect.ok.ru/offer?url=' + encodedLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            Одноклассники
          </a>
          <a
            href={'https://t.me/share/url?url=' + encodedLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            Telegram
          </a>
          <a
            href={'https://max.ru/:share?text=' + encodedLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            MAX
          </a>
          {shareOpen && typeof navigator.share === 'function' && (
            <button type="button" onClick={() => void shareWithDevice()}>
              Другие способы
            </button>
          )}
          {shareResult === 'copied' && <p role="status">Ссылка скопирована.</p>}
          {shareResult === 'manual' && (
            <label>
              Ссылка на объявление
              <input
                ref={shareInput}
                value={shareUrl}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
          )}
        </div>
        <div
          id={menuId}
          role="group"
          aria-label="Дополнительные действия"
          data-open={menuOpen}
          className={styles.secondaryControls}
        >
          {point && (
            <button
              type="button"
              className={styles.secondaryMap}
              aria-expanded={mapOpen}
              aria-controls={mapId}
              aria-label={mapLabel}
              title={mapLabel}
              onClick={() => {
                if (window.matchMedia?.(compactViewport).matches) {
                  setMenuOpen(false);
                  if (mapOpen) menuButton.current?.focus();
                  else focusMap.current = true;
                }
                setMapOpen(!mapOpen);
              }}
            >
              <MapIcon name="pin" />
              <span>{mapLabel}</span>
            </button>
          )}
          <ListingCollectionActions id={listingId} compact />
          {canComplain && (
            <div
              className={styles.secondaryComplaint}
              title="Пожаловаться на объявление"
            >
              <ListingComplaintLink listingId={listingId} />
            </div>
          )}
        </div>
      </div>
      {point && (
        <div ref={mapContainer} className={styles.mapSlot} hidden={!mapOpen}>
          <ListingLocationPanel
            id={mapId}
            open={mapOpen}
            focusable
            {...point}
          />
        </div>
      )}
    </>
  );
}
