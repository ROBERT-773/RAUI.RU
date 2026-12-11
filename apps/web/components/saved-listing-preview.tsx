import Image from 'next/image';
import { useId } from 'react';
import ListingExternalMediaLinks from './listing-external-media-links';
import type { ListingExternalMedia } from '../lib/listing-external-media';
import {
  attributeValue,
  dealLabel,
  formatListingPrice,
  saleTypeOption,
  searchCategories,
} from '../lib/labels';
import {
  commercialLand,
  dealAttributeFields,
  listingAttributeFields,
  listingAttributeName,
} from '../lib/listing-attribute-fields';
import {
  listingMetroSlots,
  metroAttributeCodes,
} from '../lib/listing-metro-fields';
import { listingStationLabel, stationLines } from '../lib/nearby-metro';
import { rentalFacts } from '../lib/rental-facts';
import { displayPartnerCommission } from '../lib/partner-commission';
import type { ListingTerms } from './listing-terms';
import styles from './saved-listing-preview.module.css';
import { PreviewContacts } from './listing-contacts';
import type { ListingContactSettings } from '../lib/contact-settings';
import { hasReadyPreview, type ListingFile } from '../lib/listing-photo-order';
import { usesApartmentSteps } from '../lib/listing-form-validation';
import type { PublishedListingSection } from './published-listing-editor';

const saleTermFields = [
  ['ownershipPeriod', 'Срок владения'],
  ['ownerCount', 'Собственников'],
  ['minorOwners', 'Есть несовершеннолетние собственники'],
  ['registeredResidents', 'Зарегистрировано жильцов'],
  ['minorResidents', 'Есть несовершеннолетние жильцы'],
  ['negotiable', 'Возможен торг'],
] as const;

const completionFields = ['living_area', 'window_view', 'renovation'] as const;

export default function SavedListingPreview({
  listing,
  property,
  propertyFields,
  media,
  contacts,
  onComplete,
}: {
  listing: {
    title: string;
    deal_type: string;
    price: string | null;
    description: string;
    terms?: ListingTerms;
    externalMedia?: ListingExternalMedia;
  };
  property: {
    category_code: string;
    attributes: Record<string, unknown>;
    address?: {
      formatted: string;
      locality?: string | null;
      latitude?: number;
      longitude?: number;
    };
  } | null;
  propertyFields: { code: string; name: string; required: boolean }[];
  media: ListingFile[];
  contacts?: ListingContactSettings | null;
  onComplete?: (section: PublishedListingSection) => void;
}) {
  const attributes = property?.attributes ?? {};
  const completionId = useId();
  const address = property?.address;
  const category = searchCategories.find(
    ({ code }) => code === property?.category_code,
  );
  const savedMetro = listingMetroSlots.flatMap((slot) => {
    const name = attributes[slot];
    if (typeof name !== 'string' || !name.trim()) return [];
    const lines = stationLines(
      name,
      address?.locality ?? undefined,
      address?.latitude,
      address?.longitude,
    );
    const times = ['walk', 'transit'].flatMap((mode) => {
      const value = attributes[`${slot}_${mode}_minutes`];
      if (typeof value !== 'number' && typeof value !== 'string') return [];
      const minutes = Number(value);
      if (!Number.isSafeInteger(minutes) || minutes <= 0) return [];
      return [
        minutes + (mode === 'walk' ? ' мин пешком' : ' мин на транспорте'),
      ];
    });
    return [
      { slot, name: listingStationLabel(name.trim(), lines), lines, times },
    ];
  });
  const isCommercialLand =
    attributes.commercial_property_type === commercialLand;
  const applicableFields = property
    ? listingAttributeFields(
        property.category_code,
        dealAttributeFields(propertyFields, listing.deal_type),
        attributes.commercial_property_type,
      )
    : [];
  const savedFields = applicableFields.filter(
    ({ code }) =>
      !metroAttributeCodes.includes(code) &&
      attributes[code] != null &&
      attributes[code] !== '',
  );
  const terms = listing.terms ?? {};
  const clientCommission =
    typeof terms.commissionFixed === 'number'
      ? terms.commissionFixed
      : terms.commission;
  const partnerCommission = displayPartnerCommission(
    terms.partnerCommissionType,
    terms.partnerCommissionAmount,
    Number(listing.price),
  );
  const savedRentalFacts = ['long_rent', 'short_rent'].includes(
    listing.deal_type,
  )
    ? rentalFacts(
        listing.terms ?? {},
        listing.deal_type,
        property?.category_code,
      )
    : [];
  const readyMedia = media
    .filter(hasReadyPreview)
    .sort(
      (left, right) =>
        Number(right.kind === 'photo') - Number(left.kind === 'photo'),
    );
  const suggestions: {
    section: PublishedListingSection;
    label: string;
    details?: string;
  }[] = [];
  if (onComplete) {
    const alreadyAdded = (kind: string) =>
      media.some(
        (file) =>
          file.kind === kind &&
          ['queued', 'processing', 'ready'].includes(file.state),
      );
    if (!alreadyAdded('photo')) {
      suggestions.push({ section: 'photos', label: 'Добавить фотографии' });
    } else if (
      usesApartmentSteps(listing.deal_type, property?.category_code) &&
      !alreadyAdded('floor_plan')
    ) {
      suggestions.push({ section: 'photos', label: 'Добавить планировку' });
    }
    if (!listing.description.trim()) {
      suggestions.push({ section: 'description', label: 'Добавить описание' });
    }
    const missingNames = completionFields.flatMap((code) => {
      const field = applicableFields.find((item) => item.code === code);
      const value = attributes[code];
      return field &&
        (value == null || (typeof value === 'string' && !value.trim()))
        ? [listingAttributeName(field, isCommercialLand)]
        : [];
    });
    if (missingNames.length > 0) {
      suggestions.push({
        section: 'property',
        label: 'Заполнить характеристики',
        details: missingNames.join(' · '),
      });
    }
  }
  return (
    <section
      className={styles.preview}
      aria-label="Сохранённые данные объявления"
    >
      {readyMedia.length > 0 && (
        <div
          className={styles.gallery}
          role="region"
          aria-label="Фотографии и планировка"
          tabIndex={0}
        >
          {readyMedia.map((item, index) => (
            <figure key={item.id}>
              <Image
                unoptimized
                src={`/api/v1/media/${item.id}/small`}
                width={800}
                height={600}
                alt={
                  item.kind === 'floor_plan'
                    ? 'Планировка в предпросмотре'
                    : 'Фото в предпросмотре'
                }
              />
              {index === 0 && item.kind === 'photo' && (
                <figcaption>Обложка</figcaption>
              )}
            </figure>
          ))}
        </div>
      )}
      <ListingExternalMediaLinks media={listing.externalMedia} />
      <h3 className={styles.title}>{listing.title || 'Черновик объявления'}</h3>
      <p>{dealLabel(listing.deal_type)}</p>
      {listing.price && (
        <p className={styles.price}>
          {formatListingPrice(listing.price, listing.deal_type)}
        </p>
      )}
      {address?.formatted && <p>{address.formatted}</p>}
      {suggestions.length > 0 && (
        <section className={styles.completion} aria-label="Что можно дополнить">
          <h4>Что можно дополнить</h4>
          <ul role="list">
            {suggestions.map(({ section, label, details }) => (
              <li key={section}>
                <button
                  type="button"
                  aria-describedby={
                    details ? completionId + '-' + section : undefined
                  }
                  onClick={() => onComplete?.(section)}
                >
                  {label}
                </button>
                {details && (
                  <span id={completionId + '-' + section}>{details}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {savedMetro.length > 0 && (
        <section aria-label="Метро и МЦД" className={styles.metro}>
          <h4>Метро и МЦД</h4>
          <ul role="list">
            {savedMetro.map(({ slot, name, lines, times }) => (
              <li key={slot}>
                <strong>
                  {lines.map(({ color, line }) => (
                    <span
                      key={line}
                      className="metro-line-mark"
                      style={{ color }}
                      aria-hidden="true"
                    >
                      М
                    </span>
                  ))}
                  {name}
                </strong>
                {lines.length > 0 && (
                  <span>{lines.map(({ line }) => line).join(', ')}</span>
                )}
                {times.length > 0 && <span>{times.join(' · ')}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {listing.deal_type === 'sale' && (
        <dl aria-label="Условия продажи">
          <div>
            <dt>Тип продажи</dt>
            <dd>{saleTypeOption(terms.saleType)?.label ?? 'Не указан'}</dd>
          </div>
          {saleTermFields.map(([code, label]) => {
            const value = terms[code];
            if (value == null || value === '') return null;
            return (
              <div key={code}>
                <dt>{label}</dt>
                <dd>{attributeValue(value)}</dd>
              </div>
            );
          })}
          {(terms.houseOffer === 'part' || terms.houseOffer === 'whole') && (
            <div>
              <dt>Что продаётся</dt>
              <dd>
                {terms.houseOffer === 'part' ? 'Часть дома' : 'Дом целиком'}
              </dd>
            </div>
          )}
          {typeof clientCommission === 'number' && (
            <div>
              <dt>Комиссия агента для клиента</dt>
              <dd>
                {clientCommission === 0
                  ? 'Без комиссии'
                  : clientCommission.toLocaleString('ru-RU') +
                    (typeof terms.commissionFixed === 'number' ? ' ₽' : ' %')}
              </dd>
            </div>
          )}
          {partnerCommission && (
            <div>
              <dt>Вознаграждение риелтору-партнёру</dt>
              <dd>{partnerCommission}</dd>
            </div>
          )}
        </dl>
      )}
      {savedRentalFacts.length > 0 && (
        <dl aria-label="Условия аренды">
          {savedRentalFacts.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {(category || savedFields.length > 0) && (
        <dl aria-label="Характеристики объекта">
          {category && (
            <div>
              <dt>Категория</dt>
              <dd>{category.label}</dd>
            </div>
          )}
          {savedFields.map((field) => (
            <div key={field.code}>
              <dt>{listingAttributeName(field, isCommercialLand)}</dt>
              <dd>{attributeValue(attributes[field.code])}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className={styles.description}>
        {listing.description.trim() || 'Описание ещё не сохранено.'}
      </p>
      {contacts && <PreviewContacts settings={contacts} />}
    </section>
  );
}
