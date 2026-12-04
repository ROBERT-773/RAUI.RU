'use client';

import Link from 'next/link';
import { useListingMark } from './use-listing-mark';
import MapIcon from './map-icon';
import styles from './listing-complaint-link.module.css';

export default function ListingComplaintLink({
  listingId,
  compact = false,
}: {
  listingId: string;
  compact?: boolean;
}) {
  const { ownerStatus } = useListingMark(listingId);
  if (ownerStatus !== 'other') return null;
  return (
    <Link
      href={
        '/support?write=1&topic=complaint&listing=' +
        encodeURIComponent(listingId)
      }
      className={styles.link}
      prefetch={false}
    >
      <MapIcon name="flag" />
      {compact ? 'Пожаловаться' : 'Пожаловаться на объявление'}
    </Link>
  );
}
