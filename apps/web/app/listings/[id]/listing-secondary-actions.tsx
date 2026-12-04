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
  point,
  initiallyOpen = false,
  canComplain,
}: {
  listingId: string;
  point?: { latitude: number; longitude: number } | undefined;
  initiallyOpen?: boolean;
  canComplain: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(initiallyOpen);
  const menuId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const mapContainer = useRef<HTMLDivElement>(null);
  const focusMap = useRef(false);
  const mapLabel = mapOpen ? 'Скрыть карту' : 'Показать на карте';

  useEffect(() => {
    if (!mapOpen || !focusMap.current) return;
    focusMap.current = false;
    const region = mapContainer.current?.querySelector<HTMLElement>('section');
    region?.focus({ preventScroll: true });
    region?.scrollIntoView?.({ block: 'nearest' });
  }, [mapOpen]);

  return (
    <>
      <div
        className={styles.secondaryActions}
        onKeyDown={(event) => {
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
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <span className={styles.secondaryToggleLabel}>Действия</span>
          <span aria-hidden="true">⋯</span>
        </button>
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
