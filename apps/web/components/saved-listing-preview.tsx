import Image from 'next/image';
import { listingCardTitle, listingTermVisible } from '@raui/types/product';
import { Plus } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import ListingExternalMediaLinks from './listing-external-media-links';
import type { ListingExternalMedia } from '../lib/listing-external-media';
import {
  attributeValue,
  dealLabel,
  formatListingPrice,
  houseOfferFieldLabel,
  houseOfferLabels,
  listingAttributeValue,
  saleTypeOption,
  readHouseOffer,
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
import { commercialRate, rentalFacts } from '../lib/rental-facts';
import {
  displayNewBuildFacts,
  newBuildAttributeCodes,
  newBuildFactsFromAttributes,
} from '../lib/new-build-facts';
import { displayPartnerCommission } from '../lib/partner-commission';
import { ListingUnitPrice, type ListingTerms } from './listing-terms';
import styles from './saved-listing-preview.module.css';
import { PreviewContacts } from './listing-contacts';
import type { ListingContactSettings } from '../lib/contact-settings';
import { hasReadyPreview, type ListingFile } from '../lib/listing-photo-order';
import { usesApartmentSteps } from '../lib/listing-form-validation';
import type {
  PublishedListingField,
  PublishedListingSection,
} from './published-listing-editor';

function previewAttribute(code: string, value: unknown) {
  if (code === 'rooms' && (value === 0 || value === '0')) return 'Студия';
  if (
    (code === 'area' || code.endsWith('_area')) &&
    (typeof value === 'number' ||
      (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)))
  ) {
    return Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 10 });
  }
  return listingAttributeValue(code, value);
}

const saleTermFields = [
  ['ownershipPeriod', 'Срок владения'],
  ['ownerCount', 'Собственников'],
  ['minorOwners', 'Есть несовершеннолетние собственники'],
  ['registeredResidents', 'Зарегистрировано жильцов'],
  ['negotiable', 'Возможен торг'],
] as const;

const completionFields = [
  ['living_area', 'Указать жилую площадь'],
  ['window_view', 'Указать вид из окон'],
  ['renovation', 'Указать тип ремонта'],
] as const;

export default function SavedListingPreview({
  listing,
  property,
  propertyFields,
  media,
  contacts,
  management,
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
  management?: ReactNode;
  onComplete?: (
    section: PublishedListingSection,
    field: PublishedListingField,
  ) => void;
}) {
  const attributes = property?.attributes ?? {};
  const monthlyApartment =
    property?.category_code === 'apartment' &&
    listing.deal_type === 'long_rent';
  // Only compare the standard ending produced by the description generator.
  const quotedRent = monthlyApartment
    ? listing.description.match(
        /(?:^|\n)Аренда — ([\d \u00a0]+(?:,\d{1,2})?) ₽ в месяц\.\s*$/u,
      )?.[1]
    : undefined;
  const priceMismatch =
    quotedRent &&
    listing.price &&
    Number(quotedRent.replace(/\s/g, '').replace(',', '.')) !==
      Number(listing.price);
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
        attributes,
        listing.deal_type,
      )
    : [];
  const savedFields = applicableFields.filter(
    ({ code }) =>
      !metroAttributeCodes.includes(code) &&
      !newBuildAttributeCodes.some((newBuildCode) => code === newBuildCode) &&
      attributes[code] != null &&
      attributes[code] !== '',
  );
  const newBuild = displayNewBuildFacts(
    property?.category_code === 'new_build'
      ? newBuildFactsFromAttributes(attributes)
      : undefined,
  );
  const terms = listing.terms ?? {};
  const saleVisible = (key: string) =>
    listingTermVisible(
      listing.deal_type,
      property?.category_code ?? 'apartment',
      key,
    );
  const saleDetails = saleTermFields.filter(
    ([code]) => saleVisible(code) && terms[code] != null && terms[code] !== '',
  );
  const houseOffer =
    property?.category_code === 'house'
      ? readHouseOffer(terms.houseOffer)
      : undefined;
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
        {
          ...terms,
          commercialRatePerMetre: commercialRate(
            listing.price,
            attributes.area,
          ),
        },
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
    field: PublishedListingField;
    label: string;
  }[] = [];
  let needsBasics = false;
  if (onComplete) {
    const alreadyAdded = (kind: string) =>
      media.some(
        (file) =>
          file.kind === kind &&
          ['queued', 'processing', 'ready'].includes(file.state),
      );
    const hasPhotos = alreadyAdded('photo');
    const hasDescription = Boolean(listing.description.trim());
    needsBasics = !hasPhotos || !hasDescription;
    if (!hasPhotos) {
      suggestions.push({
        section: 'photos',
        field: 'photo',
        label: 'Добавить фотографии',
      });
    }
    if (!hasDescription) {
      suggestions.push({
        section: 'description',
        field: 'description',
        label: 'Добавить описание',
      });
    }
    if (
      hasPhotos &&
      usesApartmentSteps(listing.deal_type, property?.category_code) &&
      !alreadyAdded('floor_plan')
    ) {
      suggestions.push({
        section: 'photos',
        field: 'floor_plan',
        label: 'Добавить планировку',
      });
    }
    for (const [field, label] of completionFields) {
      const value = attributes[field];
      if (
        applicableFields.some(({ code }) => code === field) &&
        (value == null || (typeof value === 'string' && !value.trim()))
      ) {
        suggestions.push({ section: 'property', field, label });
      }
    }
  }
  const firstSuggestion = suggestions[0];
  const completionLabel = needsBasics
    ? 'Нужны основные сведения'
    : firstSuggestion
      ? 'Можно дополнить'
      : 'Рекомендации выполнены';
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
            <figure key={item.id} data-kind={item.kind}>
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
      <div className={styles.summary}>
        <h3 className={styles.title}>
          {(
            listing.title.trim() ||
            listingCardTitle(property?.category_code, property?.attributes)
          )
            .split(
              /(\b\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?[ \u00a0\u202f]+м²)/gu,
            )
            .map((part, index) =>
              index % 2 ? <span key={index}>{part}</span> : part,
            )}
        </h3>
        {listing.price && (
          <p
            className={styles.price}
            data-long={Number(listing.price) >= 1e9 || undefined}
          >
            {formatListingPrice(listing.price, listing.deal_type, 2).replace(
              ' / ',
              ' /\u00a0',
            )}
          </p>
        )}
        <p>{dealLabel(listing.deal_type)}</p>
        {monthlyApartment && listing.price && (
          <ListingUnitPrice
            price={Number(listing.price)}
            area={attributes.area}
          />
        )}
        {address?.formatted && (
          <p className={styles.address}>{address.formatted}</p>
        )}
      </div>
      {priceMismatch && (
        <p className={styles.mismatch} role="status">
          В описании указана другая стоимость аренды. Перед отправкой сверьте
          описание с ценой за месяц.
        </p>
      )}
      {management}
      {onComplete && (
        <section className={styles.completion} aria-labelledby={completionId}>
          <div className={styles.completionHeader}>
            <div>
              <h4 id={completionId}>Информативность</h4>
              <p>{completionLabel}</p>
            </div>
            {firstSuggestion && (
              <button
                type="button"
                className={`primary ${styles.improve}`}
                aria-describedby={completionId + '-' + firstSuggestion.field}
                onClick={() =>
                  onComplete(firstSuggestion.section, firstSuggestion.field)
                }
              >
                Улучшить
              </button>
            )}
          </div>
          {firstSuggestion && (
            <section aria-labelledby={completionId + '-suggestions'}>
              <h5 id={completionId + '-suggestions'}>Что можно дополнить</h5>
              <ul role="list">
                {suggestions.map(({ section, field, label }) => (
                  <li key={field}>
                    <button
                      type="button"
                      id={completionId + '-' + field}
                      onClick={() => onComplete(section, field)}
                    >
                      <Plus size={16} aria-hidden="true" />
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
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
      {listing.deal_type === 'sale' &&
        (saleVisible('saleType') ||
          saleDetails.length > 0 ||
          houseOffer ||
          typeof clientCommission === 'number' ||
          partnerCommission) && (
          <dl aria-label="Условия продажи">
            {saleVisible('saleType') && (
              <div>
                <dt>Тип продажи</dt>
                <dd>{saleTypeOption(terms.saleType)?.label ?? 'Не указан'}</dd>
              </div>
            )}
            {saleDetails.map(([code, label]) => {
              const value = terms[code];
              return (
                <div key={code}>
                  <dt>{label}</dt>
                  <dd>{attributeValue(value)}</dd>
                </div>
              );
            })}
            {houseOffer && (
              <div>
                <dt>{houseOfferFieldLabel(listing.deal_type)}</dt>
                <dd>{houseOfferLabels[houseOffer]}</dd>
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
          {newBuild.completion && (
            <div>
              <dt>Срок сдачи ЖК</dt>
              <dd>{newBuild.completion}</dd>
            </div>
          )}
          {newBuild.finish && (
            <div>
              <dt>Отделка новостройки</dt>
              <dd>{newBuild.finish}</dd>
            </div>
          )}
          {listing.deal_type === 'sale' && newBuild.saleContract && (
            <div>
              <dt>Вид договора</dt>
              <dd>{newBuild.saleContract}</dd>
            </div>
          )}
          {savedFields.map((field) => (
            <div key={field.code}>
              <dt>
                {listingAttributeName(
                  field,
                  isCommercialLand,
                  property?.category_code,
                ).replace(/, м²$/u, ',\u00a0м²')}
              </dt>
              <dd>{previewAttribute(field.code, attributes[field.code])}</dd>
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
