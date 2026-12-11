import ListingMetrics from '../../../components/listing-metrics';
import ListingFavorite from '../../../components/listing-favorite';
import BonusHighlightBadge from '../../../components/bonus-highlight-badge';
import {
  listingStationLabel,
  nearbyListingStations,
  stationLines,
  stationNameKey,
} from '../../../lib/nearby-metro';
import {
  listingMetroSlots,
  metroAttributeCodes,
} from '../../../lib/listing-metro-fields';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import SimilarListings from './similar-listings';
import { PropertyDescription, PropertyFacts } from './property-details';
import { jsonLd } from '../../../lib/security';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { publicListingManagement, detail, site } from '../../../lib/server';
import styles from './listing-summary.module.css';
import {
  attributeLabels,
  attributeValue,
  dealLabel,
  formatListingPrice,
  saleTypeOption,
} from '../../../lib/labels';
import { rentalFacts, rentalMoveInAmount } from '../../../lib/rental-facts';
import { displayPartnerCommission } from '../../../lib/partner-commission';
import {
  catalogRegionByCode,
  catalogTitle,
  regionalCatalogPath,
  type RegionIntent,
} from '../../../lib/region-catalog';
import DetailActions from '../../../components/detail-actions';
import ListingExternalMediaLinks from '../../../components/listing-external-media-links';
import PublicPhotoGallery from '../../../components/public-photo-gallery';
import ListingSecondaryActions from './listing-secondary-actions';
import { ListingAuthors } from '../../../components/professional-identity';
import RecentlyViewedListings from '../../../components/recently-viewed-listings';
import { catalogHref } from '../../../lib/catalog-links';
import Breadcrumbs from '../../../components/breadcrumbs';
import { nearbyHotels } from '../../../lib/hotels';
import { dealGuidePath, guideForListing } from '../../../lib/deal-guides';
import { professionalListingReturn } from '../../../lib/professional-listing-return';
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const data = await detail(id);
  if (!data) notFound();
  return data
    ? {
        title: data.title + ' — RAUI.RU',
        description: data.description.slice(0, 160),
        alternates: { canonical: site + '/listings/' + id },
        openGraph: {
          title: data.title,
          description: data.description.slice(0, 160),
        },
        robots: { index: true, follow: true },
      }
    : {
        title: 'Объявление недоступно',
        robots: { index: false, follow: false },
      };
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    definition?: string;
    mode?: string;
    video?: string;
    showMap?: string;
    photo?: string;
    filters?: string;
    professionalFrom?: string;
  }>;
}) {
  const { id } = await params,
    data = await detail(id);
  if (!data) notFound();
  const { definition, mode, photo, filters, showMap, video, professionalFrom } =
    await searchParams;
  const profileContext = professionalListingReturn(
    professionalFrom,
    id,
    data.professionals ?? [],
  );
  const requestHeaders = await headers();
  const management = await publicListingManagement(id, requestHeaders);
  const callsAllowed =
    management !== 'owner' && Boolean(data.contact?.phones.length);
  const messagesAllowed =
    management !== 'owner' && data.contact?.messagesAllowed === true;
  const hasSearchContext =
    typeof definition === 'string' && definition.length <= 16000;
  const deal = dealLabel(data.dealType);
  const facts = rentalFacts(
    data.rentalTerms ?? {},
    data.dealType,
    data.property.category_code,
  );
  const moveInAmount =
    data.dealType === 'long_rent'
      ? rentalMoveInAmount(data.price, data.rentalTerms)
      : null;
  const rentCommission = facts.find(({ label }) => label === 'Комиссия');
  const noCommission =
    rentCommission?.value === 'Без комиссии' ||
    (data.dealType === 'sale' && data.clientCommission?.amount === 0);
  const saleFacts = [
    ['Тип продажи', saleTypeOption(data.saleTerms?.saleType)?.label],
    ['Срок владения', data.saleTerms?.ownershipPeriod],
    ['Собственников', data.saleTerms?.ownerCount],
    ['Зарегистрировано жильцов', data.saleTerms?.registeredResidents],
    ['Торг', data.saleTerms?.negotiable ? 'Возможен' : undefined],
  ].filter((entry) => entry[1] !== undefined);
  const documentGuide = guideForListing(
    data.property.category_code,
    data.dealType,
    data.property.attributes.market,
  );
  const images = data.media.flatMap((item) => {
    const size = item.variants.large ? 'large' : 'small';
    const variant = item.variants[size];
    return variant
      ? [
          {
            id: item.id,
            kind: item.kind,
            src: `/api/v1/media/${item.id}/${size}`,
            ...(item.variants.small && {
              thumbnail: `/api/v1/media/${item.id}/small`,
            }),
            width: variant.width,
            height: variant.height,
          },
        ]
      : [];
  });
  const photos = images.filter((image) => image.kind === 'photo');
  const plans = images.filter((image) => image.kind === 'floor_plan');
  const { latitude, longitude, district, locality, region_code } =
    data.property;
  const searchArea = {
    ...(region_code && { regionCode: region_code }),
    ...(locality && { locality }),
  };
  const similarFilters = {
    ...searchArea,
    category: data.property.category_code,
    dealType: data.dealType,
  };
  const attributeEntries = Object.entries(data.property.attributes).filter(
    ([, value]) => value != null && value !== '',
  );
  const buildingKeys = new Set([
    'building_year',
    'building_type',
    'floors',
    'elevator',
    'passenger_elevators',
    'freight_elevators',
    'parking',
    'security',
    'intercom',
    'concierge',
    'heating',
    'automatic_gates',
  ]);
  const building = attributeEntries.filter(([key]) => buildingKeys.has(key));
  const stationNames = new Set<string>();
  const stationRows = listingMetroSlots.flatMap((key) => {
    const rawName = data.property.attributes[key];
    if (typeof rawName !== 'string') return [];
    const name = rawName.trim();
    const nameKey = stationNameKey(name);
    if (!nameKey || stationNames.has(nameKey)) return [];
    stationNames.add(nameKey);
    const times = ['walk', 'transit'].flatMap((mode) => {
      const value = data.property.attributes[`${key}_${mode}_minutes`];
      if (typeof value !== 'number' && typeof value !== 'string') return [];
      const minutes = Number(value);
      if (!Number.isSafeInteger(minutes) || minutes <= 0) return [];
      return [
        minutes + (mode === 'walk' ? ' мин пешком' : ' мин на транспорте'),
      ];
    });
    const lines = stationLines(
      name,
      data.property.locality ?? undefined,
      latitude,
      longitude,
    );
    return [{ key, name, lines, times }];
  });
  const displayStations = stationRows.length
    ? stationRows
    : nearbyListingStations(latitude, longitude).map((station) => ({
        key: 'nearby-' + station.line + '-' + station.name,
        name: station.name,
        lines: [station],
        times: [],
      }));
  const [first, second, third, fourth] = displayStations.map(
    ({ key, name, lines, times }) => (
      <p key={key} className={styles.transit}>
        {lines.map((line) => (
          <span
            key={line.line}
            className="metro-line-dot"
            title={line.line}
            style={{ backgroundColor: line.color }}
          />
        ))}
        {[listingStationLabel(name, lines), ...times].join(' · ')}
      </p>
    ),
  );
  const transitDetails = (
    <>
      {first}
      {second}
      {third}
      {fourth && (
        <details className={styles.disclosure}>
          <summary>
            <span className={styles.whenClosed}>Ещё 1 станция</span>
            <span className={styles.whenOpen}>Свернуть</span>
          </summary>
          {fourth}
        </details>
      )}
    </>
  );
  const property = attributeEntries.filter(
    ([key]) =>
      !buildingKeys.has(key) &&
      !metroAttributeCodes.includes(key) &&
      (!rentCommission || key !== 'rent_commission'),
  );
  if (data.houseOffer)
    property.unshift([
      'Что продаётся',
      data.houseOffer === 'part' ? 'Часть дома' : 'Дом целиком',
    ]);
  const lodging = nearbyHotels(longitude, latitude);
  const locationUrl =
    Number.isFinite(longitude) && Number.isFinite(latitude)
      ? catalogHref({
          bounds: [
            Math.max(-180, longitude - 0.008),
            Math.max(-90, latitude - 0.004),
            Math.min(180, longitude + 0.008),
            Math.min(90, latitude + 0.004),
          ],
        }) + '&mode=map'
      : null;
  const region = catalogRegionByCode(
    data.property.region_code ??
      (data.property.locality === 'Москва' ? 'moscow' : null),
  );
  const intent: RegionIntent =
    data.property.category_code === 'apartment' &&
    (data.dealType === 'sale' || data.dealType === 'long_rent')
      ? data.dealType
      : 'all';
  const catalog = region ? regionalCatalogPath(region, intent) : null;
  const structured = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: data.title,
    description: data.description,
    url: site + '/listings/' + id,
    offers: { '@type': 'Offer', price: data.price, priceCurrency: 'RUB' },
    contentLocation: {
      '@type': 'Place',
      address: data.property.formatted,
      geo: {
        '@type': 'GeoCoordinates',
        latitude: data.property.latitude,
        longitude: data.property.longitude,
      },
    },
  };
  return (
    <main id="content">
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          ...(region && catalog
            ? [
                ...(intent === 'all'
                  ? []
                  : [
                      { label: region.name, href: regionalCatalogPath(region) },
                    ]),
                { label: catalogTitle(region, intent), href: catalog },
              ]
            : []),
          { label: data.title, href: '/listings/' + id },
        ]}
      />
      {(hasSearchContext || profileContext || !catalog) && (
        <nav className="catalog-navigation" aria-label="Навигация по каталогу">
          {hasSearchContext ? (
            <Link
              href={{
                pathname: '/search',
                query: {
                  definition,
                  mode: mode === 'map' ? 'map' : 'list',
                  ...(filters === '1' && { filters: '1' }),
                },
                hash: 'result-' + id,
              }}
            >
              Назад к результатам
            </Link>
          ) : profileContext ? (
            <Link href={profileContext}>К объявлениям профиля</Link>
          ) : (
            <Link href="/search">Все объявления</Link>
          )}
        </nav>
      )}
      <div className={photos.length ? styles.hero : styles.summaryOnly}>
        <div className={styles.summary}>
          {data.bonusHighlightUntil && (
            <BonusHighlightBadge until={data.bonusHighlightUntil} />
          )}
          {deal && <p className={styles.deal}>{deal}</p>}
          <h1>{data.title}</h1>
          <p className={styles.address}>{data.property.formatted}</p>
          {!management && transitDetails}
          <div className={styles.pricing}>
            <div className={styles.priceDetails}>
              <p className="price">
                {formatListingPrice(data.price, data.dealType)}
              </p>
              {noCommission && (
                <p className={styles.confirmedTerm}>Без комиссии</p>
              )}
            </div>
            <ListingSecondaryActions
              key={id}
              listingId={id}
              point={locationUrl ? { latitude, longitude } : undefined}
              initiallyOpen={showMap === '1'}
              canComplain={management !== 'owner'}
            />
          </div>
          {(callsAllowed || messagesAllowed) && (
            <a
              className={`${styles.action} ${styles.contactShortcut}`}
              href="#seller-contact"
            >
              Связаться с продавцом
            </a>
          )}
          {management && (
            <>
              <div className={styles.actions}>
                <Link
                  className={styles.action}
                  prefetch={false}
                  href={
                    '/account/listings?listing=' + id + '&edit=1#listing-editor'
                  }
                >
                  Редактировать объявление
                </Link>
              </div>
              {transitDetails}
            </>
          )}
          {data.metrics && (
            <ListingMetrics id={data.id} counts={data.metrics} />
          )}
          <ListingFavorite key={id} id={id} />
        </div>
        <div className={styles.mediaColumn}>
          <ListingExternalMediaLinks
            media={data.externalMedia}
            initiallyOpen={video === '1'}
          />
          {photos.length > 0 ? (
            <PublicPhotoGallery
              key={id + (photo ?? '')}
              photos={photos}
              initialSrc={photos.find((item) => item.id === photo)?.src}
            />
          ) : (
            <p>Фото пока нет</p>
          )}
        </div>
      </div>
      <div className={styles.details}>
        <aside className={styles.seller} aria-label="Продавец">
          {data.contactName && <p>Контактное лицо — {data.contactName}</p>}
          <DetailActions
            key={id}
            id={id}
            listing={{
              title: data.title,
              address: data.property.formatted,
              price: data.price,
              dealType: data.dealType,
            }}
            messagesAllowed={messagesAllowed}
            callsAllowed={callsAllowed}
            countVisit={!management}
          />
        </aside>
        <div className={styles.propertyColumn}>
          <PropertyDescription text={data.description} />
          <PropertyFacts
            items={property}
            land={data.property.category_code === 'land'}
          />
          {building.length > 0 && (
            <details
              className={`${styles.section} ${styles.disclosure} ${styles.building}`}
            >
              <summary>О здании</summary>
              <dl className={styles.facts}>
                {building.map(([key, value]) => (
                  <div key={key}>
                    <dt>{attributeLabels[key] ?? key}</dt>
                    <dd>{attributeValue(value)}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          {(locationUrl || district) && (
            <section className={styles.section}>
              <h2>Расположение</h2>
              <p>{data.property.formatted}</p>
              {district && (
                <p>
                  <Link
                    href={catalogHref({
                      ...searchArea,
                      district,
                      dealType: data.dealType,
                    })}
                  >
                    Объявления в районе {district}
                  </Link>
                </p>
              )}
              {locationUrl && (
                <p>
                  <Link href={locationUrl}>Объявления рядом на карте</Link>
                </p>
              )}
            </section>
          )}
          {lodging.length > 0 && (
            <section className="panel">
              <h2>Где остановиться рядом</h2>
              <ul>
                {lodging.map(({ hotel, km }) => (
                  <li key={hotel.slug}>
                    <Link href={hotel.path}>{hotel.name}</Link>
                    {' · '}
                    {km < 1
                      ? Math.round(km * 1000) + ' м'
                      : km.toLocaleString('ru-RU', {
                          maximumFractionDigits: 1,
                        }) + ' км'}{' '}
                    по прямой
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.dealType === 'sale' &&
            (data.partnerCommission ||
              data.clientCommission ||
              saleFacts.length > 0) && (
              <section className={styles.section}>
                <h2>Условия сделки</h2>
                {saleFacts.length > 0 && (
                  <dl className={styles.facts}>
                    {saleFacts.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {data.clientCommission && (
                  <p>
                    Комиссия агента для клиента —{' '}
                    {data.clientCommission.amount === 0
                      ? 'без комиссии'
                      : data.clientCommission.amount.toLocaleString('ru-RU') +
                        (data.clientCommission.type === 'fixed' ? ' ₽' : ' %')}
                    .
                  </p>
                )}
                {data.partnerCommission && (
                  <p>
                    Вознаграждение риелтору-партнёру —{' '}
                    {displayPartnerCommission(
                      data.partnerCommission.type,
                      data.partnerCommission.amount,
                      Number(data.price),
                    )}
                  </p>
                )}
              </section>
            )}
          {facts.length > 0 && (
            <section className={styles.section}>
              <h2>Условия аренды</h2>
              <dl className={styles.facts}>
                {moveInAmount !== null && (
                  <div>
                    <dt>
                      {data.rentalTerms?.utilitiesIncluded === true
                        ? 'Сумма при заселении'
                        : 'Сумма при заселении без коммунальных платежей'}
                    </dt>
                    <dd>
                      {moveInAmount.toLocaleString('ru-RU', {
                        maximumFractionDigits: 2,
                      })}{' '}
                      ₽
                    </dd>
                  </div>
                )}
                {facts.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {plans.length > 0 && (
            <section aria-label="Планировки">
              <h2>Планировки</h2>
              {plans.map(({ src, width, height }) => (
                <div key={src}>
                  <Image
                    className="detail-photo"
                    src={src}
                    alt="Планировка объекта"
                    width={width}
                    height={height}
                    sizes="100vw"
                    unoptimized
                  />
                  <p>
                    <a href={src} target="_blank" rel="noopener">
                      Открыть планировку в новой вкладке
                    </a>
                  </p>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
      <ListingAuthors
        profiles={data.professionals}
        sellerType={data.sellerType}
      />
      {(locality || region_code) && (
        <Suspense fallback={null}>
          <SimilarListings id={id} filters={similarFilters} />
        </Suspense>
      )}
      {!management && <RecentlyViewedListings listingId={id} />}
      {documentGuide && (
        <nav className="catalog-navigation" aria-label="Документы для сделки">
          <Link href={dealGuidePath(documentGuide)}>{documentGuide.title}</Link>
        </nav>
      )}
      <script
        type="application/ld+json"
        nonce={requestHeaders.get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{
          __html: jsonLd(structured),
        }}
      />
    </main>
  );
}
