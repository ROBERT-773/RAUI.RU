'use client';

import Image from 'next/image';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ImageOff,
} from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { CabinetListingRow } from './cabinet-listings-table';
import styles from './listing-card-photos.module.css';

export function PhotoSelection({ row }: { row: CabinetListingRow }) {
  if (!row.onSelect) return null;
  return (
    <label className={styles.pick}>
      <input
        type="checkbox"
        aria-label={row.selectionLabel ?? 'Выбрать объявление'}
        checked={row.selected ?? false}
        disabled={row.selectionDisabled}
        onChange={(event) => row.onSelect?.(event.currentTarget.checked)}
      />
      <Check size={16} strokeWidth={3} aria-hidden="true" />
    </label>
  );
}

function Slide({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span
      className={styles.unavailable}
      role="img"
      aria-label="Фото недоступно"
    >
      <ImageOff size={24} aria-hidden="true" />
    </span>
  ) : (
    <Image
      unoptimized
      src={'/api/v1/media/' + encodeURIComponent(id) + '/small'}
      alt=""
      draggable={false}
      width={480}
      height={360}
      onError={() => setFailed(true)}
    />
  );
}

export default function ListingCardPhotos({ row }: { row: CabinetListingRow }) {
  const ids = row.photoIds?.length
    ? row.photoIds
    : row.cover
      ? [row.cover]
      : [];
  if (!ids.length) return null;
  return <Carousel key={ids.join('|')} ids={ids} row={row} />;
}

function Carousel({ ids, row }: { ids: string[]; row: CabinetListingRow }) {
  const track = useRef<HTMLSpanElement>(null);
  const [index, setIndex] = useState(0);
  const [engaged, setEngaged] = useState(false);
  const multiple = ids.length > 1;
  const firstDot = Math.max(0, Math.min(index - 4, ids.length - 9));

  function move(step: number) {
    const strip = track.current;
    if (!strip) return;
    const target = (index + step + ids.length) % ids.length;
    const wrap = Math.abs(target - index) > 1;
    setEngaged(true);
    strip.scrollTo({
      left: target * strip.getBoundingClientRect().width,
      behavior: wrap ? 'instant' : 'auto',
    });
  }

  function navigate(event: KeyboardEvent) {
    if (!multiple || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  }

  const photos = (
    <span
      className={styles.track}
      ref={track}
      onScroll={(event) => {
        const strip = event.currentTarget;
        const width = strip.getBoundingClientRect().width;
        if (width > 0)
          setIndex(
            Math.max(
              0,
              Math.min(ids.length - 1, Math.round(strip.scrollLeft / width)),
            ),
          );
      }}
    >
      {ids.map((id, position) => (
        <span key={id} className={styles.slide}>
          {(position === index ||
            (engaged &&
              (Math.abs(index - position) === 1 ||
                Math.abs(index - position) === ids.length - 1))) && (
            <Slide id={id} />
          )}
        </span>
      ))}
    </span>
  );
  return (
    <div
      className={styles.gallery}
      role="group"
      aria-label={'Фотографии: ' + (row.name || 'Объявление')}
      onPointerEnter={() => setEngaged(true)}
      onPointerDown={() => setEngaged(true)}
      onFocus={() => setEngaged(true)}
      onKeyDown={navigate}
    >
      {row.openCover ? (
        <button
          type="button"
          className={styles.open}
          aria-label={row.coverLabel ?? 'Открыть карточку объявления'}
          onClick={row.openCover}
        >
          {photos}
        </button>
      ) : (
        photos
      )}
      {multiple && (
        <>
          <button
            type="button"
            className={styles.previous}
            aria-label="Предыдущее фото"
            onClick={() => move(-1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.next}
            aria-label="Следующее фото"
            onClick={() => move(1)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <span className={styles.dots} aria-hidden="true">
            {ids.slice(firstDot, firstDot + 9).map((id, n) => (
              <span
                key={id}
                data-active={firstDot + n === index || undefined}
              />
            ))}
          </span>
        </>
      )}
      {!!row.photoIds?.length && (
        <span className={styles.count} role="status" aria-atomic="true">
          <Camera size={14} aria-hidden="true" />
          <span aria-hidden="true">
            {index + 1}/{ids.length}
          </span>
          <span className={styles.srOnly}>
            Фото {index + 1} из {ids.length}
          </span>
        </span>
      )}
    </div>
  );
}
