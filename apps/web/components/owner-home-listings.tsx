'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { listingStatusLabel } from './listing-editor-status';

type Listing = { id: string; title: string; status: string };

export default function OwnerHomeListings({ canEdit }: { canEdit: boolean }) {
  const [listings, setListings] = useState<Listing[] | 'error' | null>(null);
  useEffect(() => {
    let active = true;
    api<Listing[]>('v1/listings?limit=3').then(
      (items) => {
        if (active) setListings(Array.isArray(items) ? items : 'error');
      },
      () => {
        if (active) setListings('error');
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="panel" aria-labelledby="owner-home-listings">
      <h2 id="owner-home-listings">Мои объявления</h2>
      {listings === null && <p role="status">Загружаем объявления…</p>}
      {listings === 'error' && (
        <p role="status">Не удалось загрузить список.</p>
      )}
      {Array.isArray(listings) &&
        (listings.length === 0 ? (
          <p>У вас пока нет объявлений.</p>
        ) : (
          <ul>
            {listings.map(({ id, title, status }) => (
              <li key={id}>
                {canEdit ? (
                  <Link
                    href={
                      '/account/listings?' +
                      new URLSearchParams({ listing: id })
                    }
                  >
                    {title || 'Без названия'}
                  </Link>
                ) : (
                  title || 'Без названия'
                )}
                <span> · {listingStatusLabel(status)}</span>
              </li>
            ))}
          </ul>
        ))}
      <Link href="/account/listings">Все мои объявления</Link>
    </section>
  );
}
