import 'server-only';
import type { ListingCard } from '@raui/types/product';
import { backendFetch } from './backend';
import { isListingId } from './listings-entry';
import { formatListingPrice } from './labels';

const pageSize = 20;
const dates = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeZone: 'Europe/Moscow',
});

// The public sitemap is ordered by UUID and has no expiring search cursor.
// The optional title lookup cannot change either eligibility or page order.
export async function sitemapListings(incoming: Headers, after?: string) {
  const signal = AbortSignal.timeout(2000);
  const query = new URLSearchParams({ limit: String(pageSize + 1) });
  if (after) query.set('after', after);
  let rows: { id: string; published_at: string }[];
  try {
    const response = await backendFetch(
      '/v1/search/sitemap?' + query,
      incoming,
      { signal },
    );
    if (!response.ok) return null;
    rows = await response.json();
    if (!Array.isArray(rows) || rows.length > pageSize + 1) return null;
    let previous = after ?? '';
    for (const row of rows) {
      if (
        typeof row?.id !== 'string' ||
        !isListingId(row.id) ||
        row.id <= previous ||
        typeof row.published_at !== 'string' ||
        !Number.isFinite(Date.parse(row.published_at))
      )
        return null;
      previous = row.id;
    }
  } catch {
    return null;
  }
  const batch = rows.slice(0, pageSize);
  if (!batch.length) return { links: [], next: null };
  const labels = new Map<string, string>();
  try {
    const details = await backendFetch('/v1/search/selection', incoming, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: batch.map(({ id }) => id),
        definition: { limit: pageSize },
      }),
    });
    if (details.ok) {
      const { items } = (await details.json()) as { items: ListingCard[] };
      if (Array.isArray(items))
        for (const item of items) {
          if (typeof item?.title !== 'string' || !item.title.trim()) continue;
          const place =
            typeof item.locality === 'string' ? item.locality.trim() : '';
          const price = Number(item.price);
          labels.set(
            item.id,
            [
              place,
              item.title.trim(),
              Number.isFinite(price) &&
                price > 0 &&
                formatListingPrice(price, item.deal_type),
            ]
              .filter(Boolean)
              .join(' · '),
          );
        }
    }
  } catch {
    // The list of published IDs and dates remains useful if the index is delayed.
  }
  return {
    links: batch.map(({ id, published_at }, index) => ({
      href: '/listings/' + id,
      label:
        labels.get(id) ??
        'Объявление ' +
          (index + 1) +
          ' от ' +
          dates.format(new Date(published_at)),
    })),
    next:
      rows.length > pageSize
        ? '/sitemap?after=' + batch.at(-1)!.id + '#listings'
        : null,
  };
}
