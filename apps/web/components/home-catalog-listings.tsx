import type { ListingCard } from '@raui/types/product';
import Image from 'next/image';
import Link from 'next/link';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { isListingId } from '../lib/listings-entry';
import ListingPublicSummary from './listing-public-summary';
import styles from './home-catalog-listings.module.css';

export function selectHomeOffers(
  items: ListingCard[],
  shown: Pick<ListingCard, 'id'>[],
) {
  const seen = new Set(shown.map(({ id }) => id));
  const offers: ListingCard[] = [];
  for (const item of items) {
    if (
      typeof item?.id !== 'string' ||
      !isListingId(item.id) ||
      seen.has(item.id) ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      typeof item.locality !== 'string' ||
      !item.locality.trim() ||
      !['sale', 'long_rent', 'short_rent'].includes(item.deal_type) ||
      !Number.isFinite(Number(item.price)) ||
      Number(item.price) <= 0
    )
      continue;
    seen.add(item.id);
    offers.push(item);
    if (offers.length === 6) break;
  }
  return offers;
}

export default function HomeCatalogListings({
  offers,
}: {
  offers: ListingCard[];
}) {
  if (!offers.length) return null;
  return (
    <section className="home-preview" aria-labelledby="home-catalog-title">
      <div className="home-preview-heading">
        <h2 id="home-catalog-title">Объявления по России</h2>
        <Link href="/sitemap#listings" prefetch={false}>
          Все объявления
        </Link>
      </div>
      <ul className={styles.list}>
        {offers.map((listing) => {
          const { id, title, deal_type, locality, price, media } = listing;
          const cover = media?.[0]?.id;
          return (
            <li key={id}>
              <Link
                href={'/listings/' + id}
                prefetch={false}
                className={styles.offer}
              >
                {typeof cover === 'string' && isListingId(cover) && (
                  <Image
                    src={'/api/v1/media/' + cover + '/small'}
                    width={80}
                    height={80}
                    loading="lazy"
                    alt=""
                    unoptimized
                  />
                )}
                <span className={styles.details}>
                  <span className={styles.place}>
                    {locality} · {dealLabel(deal_type)}
                  </span>
                  <strong>{formatListingPrice(price, deal_type)}</strong>
                  <span className={styles.title}>{title}</span>
                  <ListingPublicSummary listing={listing} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
