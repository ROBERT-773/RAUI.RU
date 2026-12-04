'use client';

import { useEffect, useState } from 'react';
import type { ListingCard, SearchPage } from '@raui/types/product';
import { api } from '../lib/client';
import { Card } from './card';

const historyKey = 'raui:recent-listings';
const maxEntries = 6;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export default function RecentlyViewedListings({
  listingId,
}: {
  listingId: string;
}) {
  const [results, setResults] = useState<{
    listingId: string;
    items: ListingCard[];
  }>();

  useEffect(() => {
    let ids: string[];
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem(historyKey) ?? '[]',
      );
      ids = Array.isArray(saved)
        ? Array.from(
            new Set(
              saved.filter(
                (id): id is string =>
                  typeof id === 'string' && id !== listingId && uuid.test(id),
              ),
            ),
          ).slice(0, maxEntries - 1)
        : [];
      localStorage.setItem(historyKey, JSON.stringify([listingId, ...ids]));
    } catch {
      return;
    }
    if (!ids.length) return;

    let active = true;
    void api<SearchPage>('v1/search/selection', 'POST', {
      ids,
      definition: {},
    }).then(
      (page) => {
        if (!active) return;
        const byId = new Map(page.items.map((item) => [item.id, item]));
        setResults({
          listingId,
          items: ids.flatMap((id) => byId.get(id) ?? []),
        });
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [listingId]);

  if (results?.listingId !== listingId || results.items.length === 0)
    return null;

  return (
    <section className="panel" aria-labelledby="recently-viewed-listings">
      <h2 id="recently-viewed-listings">Недавно вы смотрели</h2>
      <div className="cards">
        {results.items.map((item) => (
          <Card key={item.id} listing={item} compactHome />
        ))}
      </div>
    </section>
  );
}
