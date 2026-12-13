'use client';
import { trackInteraction } from '../lib/analytics';
import SellerContact, { type ContactListing } from './seller-contact';
import { reportListingEvent } from '../lib/listing-event';
import { Button } from '@raui/ui';
import ListingNote from './listing-note';
import ListingFavorite from './listing-favorite';
import MapIcon from './map-icon';
import { useListingMark } from './use-listing-mark';
import ListingSubscription from './listing-subscription';
import { useAccountAction } from './use-account-action';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, track } from '../lib/client';
import { listingContactCopy } from '../lib/labels';
import styles from './detail-actions.module.css';
export function ListingCollectionActions({
  id,
  compact = false,
}: {
  id: string;
  compact?: boolean;
}) {
  const [notice, setNotice] = useState('');
  const { run, dialog } = useAccountAction(setNotice);
  const { actor, note } = useListingMark(id);
  async function compare() {
    await api('v1/account/collections/compare', 'POST', { listingId: id });
    setNotice('Добавлено в сравнение.');
  }
  return (
    <>
      {dialog}
      <div className={compact ? undefined : styles.collection}>
        {!compact && <ListingFavorite id={id} />}
        <Button
          aria-label={compact ? 'Сравнить' : undefined}
          title={compact ? 'Сравнить' : undefined}
          data-listing-action={compact ? 'compare' : undefined}
          onClick={(event) =>
            run(event, 'Войдите, чтобы добавить в сравнение', compare)
          }
        >
          {compact ? (
            <>
              <MapIcon name="compare" />
              <span>Сравнить</span>
            </>
          ) : (
            'Сравнить'
          )}
        </Button>
      </div>
      {compact ? (
        <div data-listing-note="true">
          <ListingNote
            key={actor + ':' + note}
            listingId={id}
            initialNote={note}
            compact
            inActionPanel
          />
        </div>
      ) : (
        <ListingNote
          key={actor + ':' + note}
          listingId={id}
          initialNote={note}
        />
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );
}

export function ListingContactShortcut({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <a
      className={className}
      href="#seller-contact"
      onClick={() => trackInteraction('listing', 'contact_click', id)}
    >
      {children}
    </a>
  );
}

export default function DetailActions({
  id,
  messagesAllowed,
  callsAllowed,
  countVisit = true,
  listing,
}: {
  id: string;
  messagesAllowed: boolean;
  callsAllowed: boolean;
  countVisit?: boolean;
  listing?: ContactListing;
}) {
  const view = useRef<{ listingId: string; key: string } | null>(null);
  const contactCopy = listingContactCopy(listing?.dealType);
  useEffect(() => {
    if (countVisit && view.current?.listingId !== id) {
      view.current = { listingId: id, key: crypto.randomUUID() };
      void reportListingEvent(id, 'view', view.current.key);
    }
    track({ type: 'listing_viewed', listingId: id });
    void api(
      'v1/account/collections/recent',
      'POST',
      { listingId: id },
      { requireSession: true },
    ).catch(() => {});
  }, [id, countVisit]);
  return (
    <section className="panel" aria-label="Действия с объявлением">
      {(messagesAllowed || callsAllowed) && (
        <h2 id="seller-contact" className={styles.contactHeading} tabIndex={-1}>
          {contactCopy.action}
        </h2>
      )}
      <SellerContact
        key={'contact-' + id}
        id={id}
        listing={listing}
        callsAllowed={callsAllowed}
        messagesAllowed={messagesAllowed}
        countReveal={countVisit}
      />
      <div className="actions">
        <Link href="/account">Открыть аккаунт</Link>
      </div>
      <ListingSubscription key={id} id={id} />
    </section>
  );
}
