import Image from 'next/image';
import ListingExternalMediaLinks from './listing-external-media-links';
import type { ListingExternalMedia } from '../lib/listing-external-media';
import {
  attributeValue,
  dealLabel,
  formatListingPrice,
  saleTypeOption,
} from '../lib/labels';
import {
  dealAttributeFields,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import { rentalFacts } from '../lib/rental-facts';
import { displayPartnerCommission } from '../lib/partner-commission';
import type { ListingTerms } from './listing-terms';
import styles from './saved-listing-preview.module.css';
import { PreviewContacts } from './listing-contacts';
import type { ListingContactSettings } from '../lib/contact-settings';
import { hasReadyPreview, type ListingFile } from '../lib/listing-photo-order';

export default function SavedListingPreview({
  listing,
  property,
  propertyFields,
  media,
  contacts,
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
    address?: { formatted: string };
  } | null;
  propertyFields: { code: string; name: string; required: boolean }[];
  media: ListingFile[];
  contacts?: ListingContactSettings | null;
}) {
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
      {property?.address?.formatted && <p>{property.address.formatted}</p>}
      {listing.deal_type === 'sale' && (
        <dl aria-label="Условия продажи">
          <div>
            <dt>Тип продажи</dt>
            <dd>
              {saleTypeOption(listing.terms?.saleType)?.label ?? 'Не указан'}
            </dd>
          </div>
        </dl>
      )}
      {listing.deal_type === 'sale' && listing.terms?.partnerCommissionType && (
        <p>
          Вознаграждение риелтору-партнёру —{' '}
          {displayPartnerCommission(
            listing.terms.partnerCommissionType,
            listing.terms.partnerCommissionAmount,
            Number(listing.price),
          )}
        </p>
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
      {listing.deal_type === 'sale' &&
        (listing.terms?.houseOffer === 'part' ||
          listing.terms?.houseOffer === 'whole') && (
          <p>
            {listing.terms.houseOffer === 'part' ? 'Часть дома' : 'Дом целиком'}
          </p>
        )}
      {listing.deal_type === 'sale' && listing.terms?.negotiable === true && (
        <p>Возможен торг</p>
      )}
      {property && (
        <dl>
          {listingAttributeFields(
            property.category_code,
            dealAttributeFields(propertyFields, listing.deal_type),
            property.attributes.commercial_property_type,
          ).map(({ code, name }) => {
            const value = property.attributes[code];
            if (value == null || value === '') return null;
            return (
              <div key={code}>
                <dt>{name}</dt>
                <dd>{attributeValue(value)}</dd>
              </div>
            );
          })}
        </dl>
      )}
      <p className={styles.description}>
        {listing.description.trim() || 'Описание ещё не сохранено.'}
      </p>
      {contacts && <PreviewContacts settings={contacts} />}
    </section>
  );
}
