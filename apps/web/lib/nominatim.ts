type Place = {
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
};
type Region = { code: string; name: string };
type Lookup = { places: Place[]; status: 'ok' | 'busy' | 'unavailable' };
type Cached = { places: Place[]; expiresAt: number };
type NominatimState = {
  cache: Map<string, Cached>;
  inFlight: Map<string, Promise<Lookup>>;
  nextRequestAt: number;
};

const osmState = globalThis as typeof globalThis & {
  rauiAddressNominatim?: NominatimState;
};
const state = (osmState.rauiAddressNominatim ??= {
  cache: new Map(),
  inFlight: new Map(),
  nextRequestAt: 0,
});

function normalized(value: string) {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е');
}

export function publicBuildingQuery(input: unknown) {
  if (typeof input !== 'string') return undefined;
  const query = input.trim().replace(/\s+/g, ' ');
  if (
    query.length < 3 ||
    query.length > 180 ||
    /[@\d]{7,}|@|\+\s*\d|(?:^|[\s,])(?:кв\.?|квартира|офис|апартаменты|помещение|подъезд|этаж)\s*№?\s*\d/iu.test(
      query,
    )
  )
    return undefined;
  return query;
}

function providerUrl() {
  const configured = process.env.ADDRESS_NOMINATIM_URL?.trim();
  if (configured === 'off') return undefined;
  const url = new URL(
    configured || 'https://nominatim.openstreetmap.org/search',
  );
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return undefined;
  return url;
}

async function lookup(query: string): Promise<Lookup> {
  let url: URL | undefined;
  try {
    url = providerUrl();
  } catch {
    return { places: [], status: 'unavailable' };
  }
  if (!url) return { places: [], status: 'unavailable' };
  const key = `${url.href}:${normalized(query)}`;
  const now = Date.now();
  const cached = state.cache.get(key);
  if (cached && cached.expiresAt > now)
    return { places: cached.places, status: 'ok' };
  const pending = state.inFlight.get(key);
  if (pending) return pending;
  if (now < state.nextRequestAt || state.inFlight.size !== 0)
    return { places: [], status: 'busy' };

  // The production portal serves this endpoint from one web process. Count all sessions together.
  state.nextRequestAt = now + 1100;
  url.search = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'ru',
    limit: '5',
  }).toString();
  const request = Promise.resolve().then(async (): Promise<Lookup> => {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'RAUI.RU/1.0 (+https://raui.ru/)',
          'Accept-Language': 'ru',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
        redirect: 'error',
        cache: 'no-store',
      });
      if (!response.ok) {
        const retryAfter = response.headers.get('Retry-After');
        const retryMs = !retryAfter
          ? 0
          : /^\d+$/.test(retryAfter)
            ? Number(retryAfter) * 1000
            : Date.parse(retryAfter) - Date.now();
        state.nextRequestAt =
          Date.now() + Math.max(60_000, Number.isFinite(retryMs) ? retryMs : 0);
        return { places: [], status: 'unavailable' };
      }
      const value: unknown = await response.json();
      if (!Array.isArray(value)) return { places: [], status: 'unavailable' };
      const places = (value as Place[]).slice(0, 5);
      state.cache.delete(key);
      if (state.cache.size >= 1000) {
        const first = state.cache.keys().next().value;
        if (first) state.cache.delete(first);
      }
      state.cache.set(key, {
        places,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      return { places, status: 'ok' };
    } catch {
      state.nextRequestAt = Date.now() + 60_000;
      return { places: [], status: 'unavailable' };
    } finally {
      state.inFlight.delete(key);
    }
  });
  state.inFlight.set(key, request);
  return request;
}

export async function lookupNominatimBuildings(
  query: string,
  regions: readonly Region[],
) {
  const { places, status } = await lookup(query);
  const candidates = places.flatMap((place) => {
    const address = place?.address;
    if (!address || address.country_code !== 'ru' || !address.house_number)
      return [];
    const locality =
      address.city ||
      address.town ||
      address.village ||
      address.hamlet ||
      address.municipality ||
      address.state;
    if (!locality || typeof locality !== 'string') return [];
    const names = [address.state, address.region, locality]
      .filter((value): value is string => typeof value === 'string')
      .map(normalized);
    let region: Region | undefined;
    for (const name of names) {
      region = regions.find((candidate) => normalized(candidate.name) === name);
      if (region) break;
    }
    const latitude = Number(place.lat);
    const longitude = Number(place.lon);
    if (
      !region ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      return [];
    const street =
      address.road ||
      address.pedestrian ||
      address.residential ||
      address.square;
    const formatted = [locality, street, address.house_number]
      .filter(Boolean)
      .join(', ');
    return [
      {
        formatted,
        locality,
        latitude,
        longitude,
        regionCode: region.code,
        source: 'nominatim' as const,
      },
    ];
  });
  return { candidates, status };
}
