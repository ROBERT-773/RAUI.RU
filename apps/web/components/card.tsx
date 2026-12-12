'use client';

import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type TouchEvent,
} from 'react';
import Image from 'next/image';
import type { ListingCard } from '@raui/types/product';
import { money, track } from '../lib/client';
import {
  commercialLeaseTypeLabels,
  dealLabel,
  houseOfferLabels,
  pricePeriod,
} from '../lib/labels';
import { displayNewBuildFacts } from '../lib/new-build-facts';
import { supportsAnnualCommercialRent } from '../lib/search-filter-capabilities';
import { mediaHref } from '../lib/listing-external-media';
import ListingMetrics from './listing-metrics';
import ListingPaymentEstimate from './listing-payment-estimate';
import ListingStation from './listing-station';
import { ProfessionalIdentity } from './professional-identity';
import {
  nearbyListingStations,
  stationLines,
  stationNameKey,
} from '../lib/nearby-metro';
import { listingMetroSlots } from '../lib/listing-metro-fields';
import styles from './card.module.css';
import BonusHighlightBadge from './bonus-highlight-badge';
import ListingFavorite from './listing-favorite';
import ListingComplaintLink from './listing-complaint-link';
import { profileListingAnchorPrefix } from '../lib/professional-listing-return';

function numericValue(value: unknown) {
  const number =
    typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

function publishedLabel(date: Date, now: number) {
  const hours = Math.max(0, Math.floor((now - date.getTime()) / 3600000));
  const relative = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });
  if (hours < 1) return 'Менее часа назад';
  if (hours < 24) return relative.format(-hours, 'hour');
  if (hours < 168) return relative.format(-Math.floor(hours / 24), 'day');
  return date.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });
}
function floorLabel(floorValue: unknown, floorsValue: unknown) {
  const floor = numericValue(floorValue);
  const floors = numericValue(floorsValue);
  const hasFloors =
    floors !== null && Number.isSafeInteger(floors) && floors > 0;
  if (floor === null || !Number.isSafeInteger(floor))
    return hasFloors ? `Этажей в доме — ${floors}` : null;
  if (!hasFloors) return `${floor} этаж`;
  return floor <= floors ? `${floor}/${floors} этаж` : null;
}

export function Card({
  listing,
  actions,
  homeFeed = false,
  compactHome = homeFeed,
  eagerCover = false,
  summary,
  metrics = listing.overview?.metrics,
  searchContext,
  professionalFrom,
  onFavoriteChange,
  onOpenResult,
  initialPhotoId,
  onHighlight,
}: {
  listing: Pick<
    ListingCard,
    | 'id'
    | 'title'
    | 'price'
    | 'deal_type'
    | 'address'
    | 'attributes'
    | 'media'
    | 'photoCount'
  > &
    Partial<
      Pick<
        ListingCard,
        | 'locality'
        | 'category'
        | 'latitude'
        | 'longitude'
        | 'overview'
        | 'seller_type'
        | 'published_at'
        | 'newBuild'
        | 'houseOffer'
        | 'commercialLeaseType'
      >
    > & { bonusHighlightUntil?: string | null };
  actions?: React.ReactNode;
  homeFeed?: boolean;
  compactHome?: boolean;
  eagerCover?: boolean;
  onFavoriteChange?: ((saved: boolean) => void) | undefined;
  summary?: string;
  metrics?: NonNullable<ListingCard['overview']>['metrics'];
  searchContext?: {
    definition: string;
    mode: 'list' | 'map';
    filters?: string;
  };
  professionalFrom?: string;
  onOpenResult?: (photoId: string | undefined) => void;
  initialPhotoId?: string | undefined;
  onHighlight?: ((id: string | null) => void) | undefined;
}) {
  const listResult = searchContext?.mode === 'list';
  const overview = listResult ? listing.overview : undefined;
  const complexName =
    listResult || compactHome ? listing.overview?.complexName : undefined;
  const Heading = compactHome ? 'h5' : 'h2';
  const profiles = overview?.profiles ?? [];
  const video = mediaHref(overview?.videoUrl);
  const published = listing.published_at
    ? new Date(listing.published_at)
    : null;
  const [now] = useState(Date.now);
  const deal = dealLabel(listing.deal_type);
  const homeBadge =
    homeFeed &&
    (listing.category === 'new_build'
      ? 'Новостройка'
      : listing.seller_type === 'owner'
        ? 'Собственник'
        : null);
  const price = numericValue(listing.price);
  const formattedPrice =
    price !== null && price > 0
      ? money(price) + pricePeriod(listing.deal_type)
      : null;
  const attributes = listing.attributes;
  const commercialType = attributes?.commercial_property_type;
  const commercialRate =
    supportsAnnualCommercialRent(listing.deal_type, listing.category) &&
    typeof commercialType === 'string' &&
    commercialType.trim() !== '' &&
    commercialType !== 'Коворкинг';
  const area = numericValue(attributes?.area);
  const room = listing.category === 'room';
  const roomArea = room ? numericValue(attributes?.room_area) : null;
  const rooms = numericValue(
    room ? attributes?.rooms_in_apartment : attributes?.rooms,
  );
  const commission =
    listing.deal_type === 'long_rent'
      ? numericValue(attributes?.rent_commission)
      : null;
  const savedStationNames = new Set<string>();
  const savedMetroRows = listingMetroSlots.flatMap((key) => {
    const raw = attributes?.[key];
    if (typeof raw !== 'string' || !raw.trim()) return [];
    const name = raw.trim();
    const nameKey = stationNameKey(name);
    if (savedStationNames.has(nameKey)) return [];
    savedStationNames.add(nameKey);
    const lines = stationLines(
      name,
      listing.locality,
      listing.latitude,
      listing.longitude,
    );
    return [
      {
        key,
        name,
        lines,
        walk: numericValue(attributes?.[key + '_walk_minutes']),
        transit: numericValue(attributes?.[key + '_transit_minutes']),
      },
    ];
  });
  const nearby = savedMetroRows.length
    ? []
    : nearbyListingStations(listing.latitude, listing.longitude);
  const primaryMetro = compactHome
    ? nearby.find(({ line }) => !line.startsWith('МЦД-'))
    : undefined;
  const metroRows = savedMetroRows.length
    ? savedMetroRows
    : (primaryMetro ? [primaryMetro] : nearby).map((station) => ({
        key: 'nearby-' + station.line + '-' + station.name,
        name: station.name,
        lines: [station],
        walk: null,
        transit: null,
      }));
  const visibleMetroRows = metroRows.slice(0, compactHome ? 1 : 3);
  const facts = [];
  if (listing.houseOffer) facts.push(houseOfferLabels[listing.houseOffer]);
  if (listing.commercialLeaseType)
    facts.push(commercialLeaseTypeLabels[listing.commercialLeaseType]);
  if (roomArea !== null && roomArea > 0)
    facts.push(`Комната ${roomArea.toLocaleString('ru-RU')} м²`);
  if (area !== null && area > 0)
    facts.push(`${area.toLocaleString('ru-RU')} м²${room ? ' всего' : ''}`);
  if (rooms !== null && Number.isSafeInteger(rooms) && rooms >= (room ? 1 : 0))
    facts.push(
      room
        ? `${rooms} комн. в квартире`
        : rooms === 0
          ? 'Студия'
          : `${rooms} комн.`,
    );
  const newBuild = displayNewBuildFacts(listing.newBuild);
  if (newBuild.completion)
    facts.push(
      listing.newBuild?.completionYear &&
        listing.newBuild.completionStatus !== 'completed'
        ? `Сдача: ${newBuild.completion}`
        : newBuild.completion,
    );
  if (newBuild.finish) facts.push(newBuild.finish);
  if (listing.deal_type === 'sale' && newBuild.saleContract)
    facts.push(newBuild.saleContract);
  const floor = floorLabel(attributes?.floor, attributes?.floors);
  if (floor) facts.push(floor);
  const pricePerM2 =
    (listing.deal_type === 'sale' || commercialRate) &&
    price !== null &&
    price > 0 &&
    area !== null &&
    area > 0
      ? price / area
      : null;

  const [selection, setSelection] = useState<{
    listingId: string;
    photoId: string;
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const tiltFrame = useRef<number | null>(null);
  const tiltPointer = useRef({ x: 0, y: 0 });
  useEffect(
    () => () => {
      if (tiltFrame.current !== null) cancelAnimationFrame(tiltFrame.current);
    },
    [],
  );
  const hasSelection = selection?.listingId === listing.id;
  const currentId = hasSelection ? selection.photoId : initialPhotoId;
  const photoNavigation = Boolean(searchContext || homeFeed);
  const index = photoNavigation
    ? Math.max(
        0,
        listing.media.findIndex((item) => item.id === currentId),
      )
    : 0;
  const current = listing.media[index];
  const multiple = photoNavigation && listing.media.length > 1;
  const photoQuery =
    current &&
    ((searchContext && (multiple || listing.photoCount !== undefined)) ||
      (homeFeed && hasSelection))
      ? { photo: current.id }
      : {};
  const quickActions = actions && (
    <div className={compactHome ? styles.homeActions : styles.resultActions}>
      {actions}
    </div>
  );
  function move(by: number) {
    const photo =
      listing.media[(index + by + listing.media.length) % listing.media.length];
    if (photo) {
      setFailed(null);
      setSelection({ listingId: listing.id, photoId: photo.id });
    }
  }
  function finishSwipe(event: TouchEvent) {
    const start = gesture.current;
    gesture.current = null;
    const end = event.changedTouches[0];
    if (!start || !end || event.touches.length) return;
    const dx = end.clientX - start.x,
      dy = end.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 12) suppressClick.current = true;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25)
      move(dx < 0 ? 1 : -1);
  }
  function updateTilt(event: PointerEvent<HTMLElement>) {
    if (
      event.pointerType !== 'mouse' ||
      !window.matchMedia?.(
        '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)',
      ).matches
    )
      return;
    tiltPointer.current = { x: event.clientX, y: event.clientY };
    if (tiltFrame.current !== null) return;
    const card = event.currentTarget;
    tiltFrame.current = requestAnimationFrame(() => {
      tiltFrame.current = null;
      const bounds = card.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const x = Math.max(
        -1,
        Math.min(
          1,
          ((tiltPointer.current.x - bounds.left) / bounds.width) * 2 - 1,
        ),
      );
      const y = Math.max(
        -1,
        Math.min(
          1,
          ((tiltPointer.current.y - bounds.top) / bounds.height) * 2 - 1,
        ),
      );
      card.style.setProperty('--home-tilt-x', `${(-y * 2.4).toFixed(2)}deg`);
      card.style.setProperty('--home-tilt-y', `${(x * 2.4).toFixed(2)}deg`);
    });
  }
  return (
    <article
      className={
        searchContext
          ? ['card', styles.resultCard, listResult && styles.listCard]
              .filter(Boolean)
              .join(' ')
          : [
              'card',
              styles.standalone,
              compactHome && styles.homeCompact,
              homeFeed && styles.homeFeed,
            ]
              .filter(Boolean)
              .join(' ')
      }
      onPointerEnter={() => onHighlight?.(listing.id)}
      onPointerMove={homeFeed ? updateTilt : undefined}
      onPointerLeave={(event) => {
        if (homeFeed) {
          if (tiltFrame.current !== null)
            cancelAnimationFrame(tiltFrame.current);
          tiltFrame.current = null;
          event.currentTarget.style.removeProperty('--home-tilt-x');
          event.currentTarget.style.removeProperty('--home-tilt-y');
        }
        onHighlight?.(null);
      }}
      onFocus={() => onHighlight?.(listing.id)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onHighlight?.(null);
      }}
      id={searchContext ? 'result-' + listing.id : undefined}
    >
      <div className={styles.preview}>
        <Heading className={styles.heading}>
          <Link
            className={styles.link}
            id={
              professionalFrom
                ? profileListingAnchorPrefix + listing.id
                : undefined
            }
            target={searchContext?.mode === 'map' ? '_blank' : undefined}
            rel={searchContext?.mode === 'map' ? 'noopener' : undefined}
            href={{
              pathname: '/listings/' + listing.id,
              query: {
                ...searchContext,
                ...photoQuery,
                ...(professionalFrom && { professionalFrom }),
              },
            }}
            onPointerDown={() => {
              suppressClick.current = false;
            }}
            onClick={(event) => {
              if (event.detail && suppressClick.current) {
                event.preventDefault();
                suppressClick.current = false;
                return;
              }
              if (
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey
              )
                onOpenResult?.(current?.id);
              track({ type: 'result_viewed', listingId: listing.id });
            }}
          >
            <span
              className={styles.frame}
              onTouchStart={(event) => {
                suppressClick.current = false;
                const point = event.touches[0];
                gesture.current =
                  multiple && event.touches.length === 1 && point
                    ? { x: point.clientX, y: point.clientY }
                    : null;
              }}
              onTouchEnd={finishSwipe}
              onTouchCancel={() => {
                gesture.current = null;
                suppressClick.current = true;
              }}
            >
              {current && failed !== current.id ? (
                <Image
                  src={'/api' + current.url}
                  alt=""
                  width={640}
                  height={480}
                  sizes="(max-width: 700px) 100vw, 33vw"
                  loading={eagerCover && !hasSelection ? 'eager' : 'lazy'}
                  unoptimized
                  onError={() => setFailed(current.id)}
                />
              ) : (
                <span className="photo-placeholder" aria-hidden="true">
                  {current ? 'Не удалось загрузить фото' : 'Фото пока нет'}
                </span>
              )}
              {homeFeed && current && failed !== current.id && (
                <span className={styles.homePhotoAction} aria-hidden="true">
                  Смотреть
                </span>
              )}
            </span>
            {compactHome && formattedPrice && (
              <span className={'price ' + styles.homePrice}>
                {formattedPrice}
              </span>
            )}
            <span className={styles.title} title={listing.title}>
              {listing.title}
            </span>
          </Link>
        </Heading>
        {homeBadge && <span className={styles.homeBadge}>{homeBadge}</span>}
        {listing.bonusHighlightUntil && (
          <BonusHighlightBadge
            until={listing.bonusHighlightUntil}
            className={styles.promotionBadge}
          />
        )}
        {video && (
          <a
            className={styles.videoLink}
            href={'/listings/' + listing.id + '?video=1#listing-video'}
            aria-label="Смотреть видео об объекте"
          >
            ▶ Видео
          </a>
        )}
        {(multiple || (current && failed === current.id)) && (
          <div
            className={
              homeFeed
                ? styles.previewControls + ' ' + styles.homePhotoControls
                : styles.previewControls
            }
          >
            {multiple && (
              <button
                type="button"
                className={homeFeed ? styles.photoPrevious : undefined}
                aria-label="Предыдущее фото"
                onClick={() => move(-1)}
              >
                ‹
              </button>
            )}
            {multiple && (
              <span aria-live="polite" aria-atomic="true">
                {index + 1} из {listing.photoCount ?? listing.media.length}
              </span>
            )}
            {current && failed === current.id && (
              <button
                type="button"
                className={homeFeed ? styles.photoRetry : undefined}
                onClick={() => setFailed(null)}
              >
                Повторить
              </button>
            )}
            {multiple && (
              <button
                type="button"
                className={homeFeed ? styles.photoNext : undefined}
                aria-label="Следующее фото"
                onClick={() => move(1)}
              >
                ›
              </button>
            )}
          </div>
        )}
      </div>
      <div className="card-body">
        <ListingFavorite id={listing.id} onChange={onFavoriteChange} />
        <div className={styles.pricing}>
          {!compactHome && formattedPrice && (
            <p className="price">{formattedPrice}</p>
          )}
          {!compactHome && (
            <div className={styles.secondary}>
              {overview?.previousPrice &&
                price !== null &&
                overview.previousPrice > price && (
                  <p title={'Прежняя цена ' + money(overview.previousPrice)}>
                    ↓ Цена снижена · <s>{money(overview.previousPrice)}</s>
                  </p>
                )}
              {commission !== null && commission >= 0 && commission <= 100 && (
                <p
                  className={commission === 0 ? styles.noCommission : undefined}
                >
                  {commission === 0
                    ? 'Без комиссии'
                    : 'Комиссия агента ' +
                      commission.toLocaleString('ru-RU') +
                      '%'}
                </p>
              )}
              {pricePerM2 !== null && Number.isFinite(pricePerM2) && (
                <p>
                  {pricePerM2 < 1 ? 'Менее 1 ₽' : money(pricePerM2)}/м²
                  {commercialRate && '/мес.'}
                  {commercialRate && Number.isFinite(pricePerM2 * 12) && (
                    <>
                      {' '}
                      ·{' '}
                      {pricePerM2 * 12 < 1
                        ? 'менее 1 ₽'
                        : money(pricePerM2 * 12)}
                      /м²/год
                    </>
                  )}
                </p>
              )}
            </div>
          )}
          {listResult && quickActions}
        </div>
        <div className={styles.details}>
          {!compactHome && (metrics || deal) && (
            <div className={styles.secondary}>
              {metrics && <ListingMetrics id={listing.id} counts={metrics} />}
              {deal && <p className="deal-type">{deal}</p>}
            </div>
          )}
          {facts.length > 0 && (
            <p className={styles.facts}>{facts.join(' · ')}</p>
          )}
          {visibleMetroRows.length > 0 && (
            <ul className={styles.metro} role="list" aria-label="Метро и МЦД">
              {visibleMetroRows.map(({ key, name, lines, walk, transit }) => {
                const walking =
                  walk !== null && walk > 0 ? `${walk} мин пешком` : '';
                const transport =
                  transit !== null && transit > 0 && (!compactHome || !walking)
                    ? `${transit} мин на транспорте`
                    : '';
                return (
                  <li key={key}>
                    <ListingStation
                      name={name}
                      lines={lines}
                      times={[walking, transport].filter(Boolean)}
                      compact={compactHome}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <p className={styles.address} title={listing.address}>
            {listing.address}
          </p>
          {complexName && (
            <p className={styles.address}>
              {/^ЖК\s/iu.test(complexName) ? complexName : 'ЖК ' + complexName}
            </p>
          )}
          <div className={styles.secondary}>
            {overview &&
              listing.deal_type === 'sale' &&
              price !== null &&
              price > 0 && <ListingPaymentEstimate price={price} />}
            {overview?.excerpt && (
              <p className={styles.excerpt}>{overview.excerpt}</p>
            )}
            {profiles.length > 0 ? (
              <div className={styles.sellers}>
                {profiles.map((profile) => (
                  <div className={styles.sellerPreview} key={profile.id}>
                    <Link href={'/professionals/' + profile.id}>
                      {profile.name}
                    </Link>
                    <div className={styles.popover}>
                      <ProfessionalIdentity profile={profile} />
                      {profile.kind === 'agent' && (
                        <span className={styles.verified}>
                          ✓ Профиль подтверждён
                        </span>
                      )}
                      {profile.listingCount !== undefined && (
                        <p>Активных объявлений: {profile.listingCount}</p>
                      )}
                      {profile.rating != null && (
                        <span>★ {profile.rating.toLocaleString('ru-RU')}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              overview && (
                <p>
                  {[overview.contactName, overview.organizationName]
                    .filter(Boolean)
                    .join(' · ') ||
                    (
                      {
                        owner: 'Собственник',
                        agent: 'Риелтор',
                        agency: 'Агентство',
                        developer: 'Застройщик',
                      } as Record<string, string>
                    )[listing.seller_type ?? '']}
                </p>
              )
            )}
            {listResult &&
              published &&
              Number.isFinite(published.getTime()) && (
                <time dateTime={published.toISOString()}>
                  {publishedLabel(published, now)}
                </time>
              )}
            {!compactHome && summary && (
              <p className="card-summary">{summary}</p>
            )}
          </div>
          {!compactHome && (
            <div className={styles.secondary}>
              <ListingComplaintLink listingId={listing.id} compact />
            </div>
          )}
        </div>
        {compactHome || searchContext?.mode === 'map'
          ? quickActions
          : !searchContext && actions}
      </div>
    </article>
  );
}
