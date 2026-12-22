import ListingMetrics from '../../../components/listing-metrics';
import {
  cleanListingTerms,
  isLongRentHousing,
  rentalNoCommission,
} from '@raui/types/product';
import { Availability, rub } from '../../../components/listing-public-summary';
import ConfirmAvailability from '../../../components/confirm-availability';
import MoveInCalculator from '../../../components/move-in-calculator';
import ListingFavorite from '../../../components/listing-favorite';
import ListingStation from '../../../components/listing-station';
import BonusHighlightBadge from '../../../components/bonus-highlight-badge';
import {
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
import { listingPresentation } from './listing-seo';
import { PropertyDescription, PropertyFacts } from './property-details';
import { jsonLd } from '../../../lib/security';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { publicListingManagement, detail, site } from '../../../lib/server';
import { BackendRateLimitError } from '../../../lib/backend';
import CatalogUnavailable from '../../../components/catalog-unavailable';
import PublicRateLimit from '../../../components/public-rate-limit';
import styles from './listing-summary.module.css';
import {
  attributeLabels,
  listingAttributeValue,
  listingContactCopy,
  dealLabel,
  formatListingPrice,
  houseOfferFieldLabel,
  houseOfferLabels,
  saleTypeOption,
} from '../../../lib/labels';
import {
  commercialRate,
  rentalFacts,
  assumesTenantFee,
  rentalMoveInAmount,
} from '../../../lib/rental-facts';
import { displayPartnerCommission } from '../../../lib/partner-commission';
import {
  catalogTitle,
  dolgoprudnyCatalog,
  regionalCatalogPath,
  type RegionIntent,
} from '../../../lib/region-catalog';
import DetailActions from '../../../components/detail-actions';
import ListingExternalMediaLinks from '../../../components/listing-external-media-links';
import PublicPhotoGallery from '../../../components/public-photo-gallery';
import ListingSecondaryActions from './listing-secondary-actions';
import ListingPrintButton from './listing-print-button';
import {
  ListingAuthors,
  ListingAuthorSummary,
} from '../../../components/listing-authors';
import RecentlyViewedListings from '../../../components/recently-viewed-listings';
import { catalogHref } from '../../../lib/catalog-links';
import Breadcrumbs from '../../../components/breadcrumbs';
import { dealGuidePath, guideForListing } from '../../../lib/deal-guides';
import { professionalListingReturn } from '../../../lib/professional-listing-return';
import { publicListingAttributeEntries } from '../../../lib/listing-attribute-fields';
function readListing(id: string) {
  return detail(id).catch((error: unknown) => {
    if (error instanceof BackendRateLimitError) return error;
    throw error;
  });
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const data = await readListing(id);
  if (data === 'unavailable' || data instanceof BackendRateLimitError)
    return {
      title: 'Объявление — RAUI.RU',
      robots: { index: false, follow: true },
    };
  if (!data) notFound();
  return listingPresentation(data).metadata;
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
    data = await readListing(id);
  if (data === 'unavailable')
    return <CatalogUnavailable title="Объявление" listing />;
  if (data instanceof BackendRateLimitError)
    return (
      <PublicRateLimit
        title="Объявление"
        retryAfterSeconds={data.retryAfterSeconds}
      />
    );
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
  const editorQuery = new URLSearchParams({ listing: id, edit: '1' });
  const callsAllowed =
    management !== 'owner' && Boolean(data.contact?.phones.length);
  const messagesAllowed =
    management !== 'owner' && data.contact?.messagesAllowed === true;
  const hasSearchContext =
    typeof definition === 'string' && definition.length <= 16000;
  const deal = dealLabel(data.dealType);
  const contactCopy = listingContactCopy(data.dealType);
  const facts = rentalFacts(
    {
      ...data.rentalTerms,
      commercialLeaseType: data.commercialLeaseType,
      commercialRatePerMetre:
        commercialRate(data.price, data.property.attributes.area) ??
        data.rentalTerms?.commercialRatePerMetre,
    },
    data.dealType,
    data.property.category_code,
  );
  const housingRent = isLongRentHousing(
    data.dealType,
    data.property.category_code,
  );
  const moveInAmount = housingRent
    ? rentalMoveInAmount(data.price, data.rentalTerms)
    : null;
  const rentCommission = facts.find(({ label }) => label === 'Комиссия');
  const noCommission =
    (housingRent && rentalNoCommission(data.rentalTerms) === true) ||
    rentCommission?.value === 'Без комиссии' ||
    (data.dealType === 'sale' && data.clientCommission?.amount === 0);
  const sale =
    data.dealType === 'sale' && data.saleTerms
      ? cleanListingTerms(
          data.dealType,
          data.property.category_code,
          data.saleTerms,
        )
      : undefined;
  const saleFacts = [
    ['Тип продажи', saleTypeOption(sale?.saleType)?.label],
    ['Срок владения', sale?.ownershipPeriod],
    ['Собственников', sale?.ownerCount],
    ['Зарегистрировано жильцов', sale?.registeredResidents],
    ['Торг', sale?.negotiable ? 'Возможен' : undefined],
  ].filter((entry) => entry[1] !== undefined);
  const documentGuide = guideForListing(
    data.property.category_code,
    data.dealType,
    data.property.attributes.market,
  );
  const { photos, plans, region, land, headline, structured } =
    listingPresentation(data);
  const coverPhoto = photos[0];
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
  const category = data.property.category_code;
  const attributeEntries = publicListingAttributeEntries(
    data.property.attributes,
    category,
    data.dealType,
  );
  const buildingKeys = new Set([
    'building_year',
    'building_type',
    'country_house_material',
    'floors',
    'elevator',
    'passenger_elevators',
    'freight_elevators',
    'parking',
    'security',
    'intercom',
    'concierge',
    'heating',
    'country_heating_type',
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
        <ListingStation name={name} lines={lines} times={times} />
      </p>
    ),
  );
  const transitDetails = displayStations.length > 0 && (
    <div role="group" aria-label="Метро и МЦД">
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
    </div>
  );
  const property = attributeEntries.filter(
    ([key]) =>
      !buildingKeys.has(key) &&
      !metroAttributeCodes.includes(key) &&
      (!rentCommission || key !== 'rent_commission'),
  );
  if (data.houseOffer)
    property.unshift([
      houseOfferFieldLabel(data.dealType),
      houseOfferLabels[data.houseOffer],
    ]);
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
  const intent: RegionIntent =
    data.dealType === 'sale' &&
    ['apartment', 'new_build', 'secondary'].includes(category)
      ? 'sale'
      : data.dealType === 'long_rent' && category === 'apartment'
        ? 'long_rent'
        : 'all';
  const catalog = region ? regionalCatalogPath(region, intent) : null;
  return (
    <main id="content" className={management ? styles.printPage : undefined}>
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
            : [{ label: 'Поиск недвижимости', href: '/search' }]),
          ...((intent === 'sale' ||
            (intent === 'long_rent' &&
              data.property.category_code === 'apartment')) &&
          region_code === dolgoprudnyCatalog.regionCode &&
          locality === dolgoprudnyCatalog.locality
            ? [
                {
                  label: locality,
                  href:
                    intent === 'long_rent'
                      ? dolgoprudnyCatalog.rentPath
                      : dolgoprudnyCatalog.path,
                },
              ]
            : []),
          { label: headline, href: '/listings/' + id },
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
          <h1>{headline}</h1>
          <p className={styles.address}>{data.property.formatted}</p>
          {!management && transitDetails}
          <div className={styles.pricing}>
            <div className={styles.priceDetails}>
              <p className="price">
                {formatListingPrice(data.price, data.dealType)}
              </p>
              {noCommission && (
                <p className={styles.confirmedTerm}>
                  {housingRent && data.rentalTerms?.commissionPayer === 'owner'
                    ? 'Без комиссии для арендатора'
                    : 'Без комиссии'}
                </p>
              )}
              {housingRent && (
                <p>
                  {moveInAmount === null ? (
                    'Сумма при заселении требует уточнения'
                  ) : (
                    <>
                      <strong>
                        При заселении{' '}
                        {rub(moveInAmount).replace(' ₽', '\u00a0₽')}
                      </strong>
                      {data.rentalTerms?.utilitiesIncluded !== true &&
                        ' без ЖКУ'}
                      {assumesTenantFee(data.rentalTerms) &&
                        ' · Уточните, кто платит комиссию'}
                    </>
                  )}
                </p>
              )}
              <Availability
                seller={data.sellerType}
                confirmed={data.availabilityConfirmedAt}
              />
            </div>
            <ListingSecondaryActions
              key={id}
              listingId={id}
              shareUrl={site + '/listings/' + encodeURIComponent(id)}
              point={locationUrl ? { latitude, longitude } : undefined}
              initiallyOpen={showMap === '1'}
              canComplain={management !== 'owner'}
            />
          </div>
          <ListingAuthorSummary profiles={data.professionals} />
          {(callsAllowed || messagesAllowed) && (
            <Link
              prefetch={false}
              className={`${styles.action} ${styles.contactShortcut}`}
              href="#seller-contact"
            >
              {contactCopy.action}
            </Link>
          )}
          {management && (
            <>
              <div className={styles.actions}>
                <Link
                  className={styles.action}
                  prefetch={false}
                  href={`/account/listings?${editorQuery}#listing-editor`}
                >
                  Редактировать объявление
                </Link>
                <Link
                  className={`${styles.action} ${styles.photoEdit}`}
                  prefetch={false}
                  href={`/account/listings?${editorQuery}&section=photos#listing-editor`}
                >
                  Редактировать фото
                </Link>
                <ListingPrintButton />
              </div>
              {management === 'owner' && data.version !== undefined && (
                <ConfirmAvailability
                  key={id + ':' + data.version}
                  id={id}
                  version={data.version}
                />
              )}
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
        <aside className={styles.seller} aria-label={contactCopy.label}>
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
            land={land}
            room={category === 'room'}
            newBuild={data.newBuild}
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
                    <dd>{listingAttributeValue(key, value)}</dd>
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
                        (data.clientCommission.type === 'fixed'
                          ? '\u00a0₽'
                          : '\u00a0%')}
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
          {housingRent && (
            <MoveInCalculator
              key={id + ':' + data.version}
              rent={data.price}
              terms={data.rentalTerms}
            />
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
                    <dd>{rub(moveInAmount).replace(' ₽', '\u00a0₽')}</dd>
                  </div>
                )}
                {facts.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {typeof value === 'string'
                        ? value.replace(' ₽', '\u00a0₽')
                        : value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {plans.length > 0 && (
            <section aria-label="Планировки">
              <h2>Планировки</h2>
              {plans.map(({ src, width, height, alt }) => (
                <div key={src}>
                  <Image
                    className="detail-photo"
                    src={src}
                    alt={alt}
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
        messagesAllowed={messagesAllowed}
        callsAllowed={callsAllowed}
        managed={Boolean(management)}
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
      {management && (
        <article
          className={styles.printSheet}
          aria-label="Объявление для печати"
          hidden
        >
          <div className={styles.printHeading}>
            {deal && <p>{deal}</p>}
            <h2>{headline}</h2>
            <p>{data.property.formatted}</p>
            <p className={styles.printPrice}>
              {formatListingPrice(data.price, data.dealType)}
            </p>
            <p className={styles.printReference}>Номер объявления {id}</p>
          </div>
          {coverPhoto && (
            <Image
              className={styles.printCover}
              src={coverPhoto.src}
              alt={coverPhoto.alt}
              width={coverPhoto.width}
              height={coverPhoto.height}
              unoptimized
              loading="eager"
            />
          )}
          {data.description.trim() && (
            <section className={styles.section}>
              <h2>Описание</h2>
              <p className={styles.description}>{data.description.trim()}</p>
            </section>
          )}
          <PropertyFacts
            items={[...property, ...building]}
            land={land}
            room={category === 'room'}
            newBuild={data.newBuild}
            expanded
          />
        </article>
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
