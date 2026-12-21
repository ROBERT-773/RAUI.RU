import {
  isLongRentHousing,
  rentalMoveInAmount,
  type ListingCard,
} from '@raui/types/product';
import styles from './listing-budget.module.css';
import { assumesTenantFee } from '../lib/rental-facts';

const authors: Record<string, string> = {
  owner: 'Собственник',
  agent: 'Агент',
  agency: 'Агентство',
  developer: 'Застройщик',
};

export function Availability({
  seller,
  confirmed,
}: {
  seller?: string | undefined;
  confirmed?: string | undefined;
}) {
  const verified =
    confirmed && Number.isFinite(Date.parse(confirmed)) ? confirmed : undefined;
  const role =
    seller && Object.hasOwn(authors, seller) ? authors[seller] : undefined;
  return (
    <span className={styles.meta}>
      {role && <span>{role}</span>}
      <span>
        {verified ? (
          <>
            Автор подтвердил актуальность{' '}
            <time dateTime={verified}>
              {new Date(verified).toLocaleDateString('ru-RU', {
                timeZone: 'Europe/Moscow',
              })}
            </time>
          </>
        ) : (
          'Актуальность пока не подтверждена'
        )}
      </span>
    </span>
  );
}

export function rub(amount: number) {
  return amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
}

export default function ListingPublicSummary({
  listing,
}: {
  listing: Pick<ListingCard, 'price' | 'deal_type'> &
    Partial<
      Pick<
        ListingCard,
        | 'category'
        | 'availabilityConfirmedAt'
        | 'seller_type'
        | 'moveInAmount'
        | 'rentalTerms'
        | 'noCommission'
      >
    >;
}) {
  const rent =
    !!listing.category &&
    isLongRentHousing(listing.deal_type, listing.category);
  const amount = rent
    ? (listing.moveInAmount ??
      rentalMoveInAmount(listing.price, listing.rentalTerms))
    : null;
  return (
    <span className={styles.brief}>
      {rent && (
        <span>
          {amount == null ? (
            'Сумма при заселении требует уточнения'
          ) : (
            <>
              <strong>При заселении {rub(amount)}</strong>
              {listing.rentalTerms?.utilitiesIncluded !== true && ' без ЖКУ'}
              {assumesTenantFee(listing.rentalTerms) &&
                ' · Уточните, кто платит комиссию'}
            </>
          )}
          {listing.noCommission === true && ' · Без комиссии для арендатора'}
        </span>
      )}
      <Availability
        seller={listing.seller_type}
        confirmed={listing.availabilityConfirmedAt}
      />
    </span>
  );
}
