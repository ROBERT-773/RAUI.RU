'use client';

import { useEffect, useState } from 'react';
import { descriptionError } from '@raui/config/listing-text';
import {
  LISTING_DESCRIPTION_LIMIT,
  listingCardTitle,
} from '@raui/types/product';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { shortRentTimeFacts } from '../lib/rental-facts';
import { ListingInlineEdit } from './listing-inline-edit';
import { HeicPlaceholder } from './listing-upload-thumbnail';
import styles from './publication-live-preview.module.css';

type PreviewProps = {
  id?: string;
  title?: string | undefined;
  property?: string | undefined;
  deal?: string | undefined;
  category?: string | undefined;
  address?: string | undefined;
  price?: string | number | undefined;
  attributes?: Record<string, unknown> | undefined;
  terms?: Record<string, unknown> | undefined;
  cover?: { id: string; url: string; rotation?: number } | undefined;
  coverFile?: File | undefined;
  coverStatus?: string | undefined;
  localRotation?: number | undefined;
  description?: string | undefined;
  edit?: {
    title: (value: string) => void;
    description: (value: string) => void;
    price: (value: string) => void;
    disabled?: boolean;
    titleLimit: number;
    descriptionLimit: number;
  };
};

const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

function displayAreaUnits(text: string) {
  return text.replace(
    /\b\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?[ \u00a0\u202f]+м²/giu,
    (size) => size.replace(/[ \u202f]/gu, '\u00a0'),
  );
}

function areaNumber(raw: unknown) {
  return Number(
    String(raw ?? '')
      .replace(/\s/gu, '')
      .replace(',', '.'),
  );
}

function CoverImage({
  src,
  rotation,
  local,
  status,
}: {
  src: string | undefined;
  rotation: number;
  local: boolean;
  status: string | undefined;
}) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    // Retry the same processed variant once, preserving its rotation and access path.
    const retry = attempt
      ? (src.includes('?') ? '&' : '?') + 'retry=' + attempt
      : '';
    return (
      <img
        key={attempt}
        src={src + retry}
        alt="Обложка объявления"
        data-quarter-turn={Math.abs(rotation) % 180 === 90 || undefined}
        onError={() => {
          if (!local && attempt === 0) setAttempt(1);
          else setFailed(true);
        }}
        style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
      />
    );
  }
  const canRetry = failed && !local;
  return (
    <div className={styles.visualPlaceholder}>
      {!canRetry && (
        <svg
          aria-hidden="true"
          viewBox="0 0 40 40"
          width="40"
          height="40"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <rect x="5" y="7" width="30" height="26" rx="4" />
          <path d="m6 27 9-9 7 6 4-4 8 8" />
          <circle cx="25" cy="14" r="2" />
        </svg>
      )}
      <span role={canRetry || status ? 'status' : undefined}>
        {canRetry
          ? 'Не удалось загрузить обложку'
          : status || 'Здесь появится обложка'}
      </span>
      {canRetry && (
        <button
          type="button"
          onClick={() => {
            setAttempt((previous) => previous + 1);
            setFailed(false);
          }}
        >
          Повторить
        </button>
      )}
    </div>
  );
}

export default function PublicationLivePreview({
  id,
  title,
  property,
  deal,
  category,
  address,
  price,
  attributes,
  terms,
  cover,
  coverFile,
  coverStatus,
  localRotation,
  description,
  edit,
}: PreviewProps) {
  const [localCover, setLocalCover] = useState<{ file: File; url: string }>();

  const waitingForConversion =
    coverFile?.type === 'image/heic' || coverFile?.type === 'image/heif';
  useEffect(() => {
    if (
      !coverFile ||
      waitingForConversion ||
      typeof URL.createObjectURL !== 'function'
    )
      return;
    const url = URL.createObjectURL(coverFile);
    let active = true;
    queueMicrotask(() => {
      if (active) setLocalCover({ file: coverFile, url });
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [coverFile, waitingForConversion]);

  const localUrl = localCover?.file === coverFile ? localCover?.url : undefined;
  const selectedImage = localUrl ?? cover?.url;
  const rotation = (localUrl ? localRotation : cover?.rotation) ?? 0;
  const value = Number(price);
  const room = category === 'room';
  const area = areaNumber(room ? attributes?.room_area : attributes?.area);
  const apartment = [
    'apartment',
    'secondary',
    'new_build',
    'aparthotel',
  ].includes(category ?? '');
  const rawRooms = String(
    (room ? attributes?.rooms_in_apartment : attributes?.rooms) ?? '',
  ).trim();
  const rooms =
    apartment && (rawRooms === 'studio' || attributes?.studio === true)
      ? 0
      : rawRooms
        ? Number(rawRooms)
        : NaN;
  const fallbackTitle = category
    ? listingCardTitle(category, attributes)
    : property;
  const caption = displayAreaUnits(title?.trim() || fallbackTitle || '');
  // A room's area and number of rooms in its apartment have separate meanings.
  const heading = apartment ? caption.toLowerCase() : '';
  const showsArea = Array.from(
    heading.matchAll(/(?:^|[\s,(])(\d+(?:\s\d{3})*(?:[.,]\d+)?)\s*м²/gu),
  ).some(([, size]) => areaNumber(size) === area);
  const showsRooms =
    rooms === 0
      ? /(?:^|[\s,(\u2010\u2011-])студия(?![\p{L}\d])/u.test(heading)
      : Array.from(
          heading.matchAll(
            /(?:^|[\s,(])(\d+)(?:[-\u2010\u2011]комнатн(?:ая|ые)|\s+комн\.)(?!\p{L})/gu,
          ),
        ).some(([, count]) => Number(count) === rooms);
  const dealText = deal ? dealLabel(deal) : undefined;
  const priceText =
    Number.isFinite(value) && value > 0
      ? formatListingPrice(value, deal ?? '', 2)
          .replace(/(\d)\s(?=\d)/gu, '$1 ')
          .replace(' / ', ' /\u00a0')
      : undefined;
  const facts = [
    !showsArea && Number.isFinite(area) && area > 0
      ? `${room ? 'Комната ' : ''}${decimal.format(area)}\u00a0м²`
      : '',
    room &&
    deal === 'sale' &&
    area > 0 &&
    value > 0 &&
    Number.isFinite(value / area)
      ? (value / area < 1
          ? 'Менее 1 ₽'
          : formatListingPrice(value / area, 'sale')) + '/м²'
      : '',
    !showsRooms && Number.isInteger(rooms) && rooms >= (room ? 1 : 0)
      ? room
        ? `${rooms}\u00a0комн. в квартире`
        : rooms === 0
          ? 'Студия'
          : `${rooms}\u00a0комн.`
      : '',
    ...shortRentTimeFacts(terms, deal, category).map(
      ({ label, value }) => `${label} ${value}`,
    ),
  ].filter(Boolean);

  return (
    <aside
      id={id}
      tabIndex={id ? -1 : undefined}
      className={styles.preview}
      aria-label="Живой предпросмотр"
    >
      <div className={styles.previewHeading}>
        <svg
          aria-hidden="true"
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
        <h2>Живой предпросмотр</h2>
      </div>
      {edit && (
        <p className={styles.previewHint}>
          Нажмите на текст, чтобы изменить его.
        </p>
      )}
      <div className={styles.card}>
        <div className={styles.image}>
          {waitingForConversion ? (
            <HeicPlaceholder />
          ) : (
            <CoverImage
              key={selectedImage}
              src={selectedImage}
              local={Boolean(localUrl)}
              rotation={rotation}
              status={
                coverStatus ??
                (coverFile ? 'Обложка появится после обработки' : undefined)
              }
            />
          )}
          {dealText && <p className={styles.deal}>{dealText}</p>}
        </div>
        <div className={styles.cardContent}>
          {edit ? (
            <div className={styles.price}>
              <ListingInlineEdit
                label="Цена в предпросмотре"
                editLabel="Редактировать цену"
                value={price?.toString() ?? ''}
                displayValue={priceText}
                placeholder="Укажите цену"
                inputMode="decimal"
                disabled={edit.disabled}
                normalize={(value) =>
                  value.replace(/\s/gu, '').replace(',', '.')
                }
                onChange={edit.price}
              />
            </div>
          ) : (
            <p className={styles.price}>{priceText ?? 'Цена не указана'}</p>
          )}
          <div className={styles.listingTitle}>
            {edit ? (
              <ListingInlineEdit
                label="Название в предпросмотре"
                error={descriptionError(title ?? '')}
                editLabel="Редактировать название"
                value={title ?? ''}
                displayValue={caption}
                placeholder={caption || 'Название по желанию'}
                maxLength={edit.titleLimit}
                disabled={edit.disabled}
                onChange={edit.title}
              />
            ) : (
              caption || 'Ваше объявление'
            )}
          </div>
          {facts.length > 0 && (
            <ul className={styles.facts} aria-label="Характеристики">
              {facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          )}
          <p className={styles.address}>
            {address?.trim() || 'Адрес не указан'}
          </p>
          {edit ? (
            <div className={styles.descriptionEditor}>
              <ListingInlineEdit
                label="Описание в предпросмотре"
                error={descriptionError(description ?? '')}
                editLabel="Редактировать описание"
                value={description ?? ''}
                placeholder="Добавьте описание"
                maxLength={Math.min(
                  edit.descriptionLimit,
                  LISTING_DESCRIPTION_LIMIT,
                )}
                disabled={edit.disabled}
                onChange={edit.description}
                multiline
              />
            </div>
          ) : description?.trim() ? (
            <p className={styles.description}>{description.trim()}</p>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
