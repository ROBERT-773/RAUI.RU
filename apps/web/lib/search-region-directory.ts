import { api } from './client';

function cachedLookup<T>(
  load: () => Promise<T>,
  maxAgeMs: number,
  shouldCache: (value: T) => boolean = () => true,
) {
  let pending: Promise<T> | undefined;
  let saved: { value: T; validUntil: number } | undefined;
  return () => {
    if (saved && Date.now() < saved.validUntil)
      return Promise.resolve(saved.value);
    if (!pending) {
      pending = load()
        .then((value) => {
          if (shouldCache(value))
            saved = { value, validUntil: Date.now() + maxAgeMs };
          return value;
        })
        .finally(() => {
          pending = undefined;
        });
    }
    return pending;
  };
}

// Only public filter metadata is reused for this search screen. Listings, map
// results and account data always go through their usual fresh requests.
export function createRegionDirectory() {
  return {
    regions: cachedLookup(
      () => api<{ items: { code: string; name: string }[] }>('v1/regions'),
      15 * 60_000,
      ({ items }) => items.length > 0,
    ),
    counts: cachedLookup(
      () =>
        api<{ items: { code: string; count: number }[] }>(
          'v1/search/region-counts',
        ),
      60_000,
    ),
  };
}
