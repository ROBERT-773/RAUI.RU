import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type OfflineAddressScope = {
  address?: string | undefined;
  regionCode?: string | undefined;
  locality?: string | undefined;
};

type AddressRow = {
  id: number;
  street: string;
  street_key: string;
  house: string;
  house_key: string;
  locality: string;
  region_code: string;
  longitude: number;
  latitude: number;
  levels: number | null;
  year: number | null;
  metro: string | null;
};

function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .trim()
    .replace(/\s+/gu, ' ');
}
export { normalize as normalizeAddressText };

type Coordinates = { latitude: number; longitude: number };

export function addressDistanceMeters(a: Coordinates, b: Coordinates) {
  const radians = Math.PI / 180;
  const haversine =
    Math.sin(((b.latitude - a.latitude) * radians) / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin(((b.longitude - a.longitude) * radians) / 2) ** 2;
  return 12742017.6 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function streetTerms(value: string) {
  const expanded = normalize(value).replace(
    /(?<![\p{L}\d])(?:б[\s-]?р|пр[\s-]?т|ул|пер|наб|ш)(?![\p{L}\d])/gu,
    (abbr) => {
      if (abbr.startsWith('б')) return 'бульвар';
      if (abbr.startsWith('пр')) return 'проспект';
      return (
        {
          ул: 'улица',
          пер: 'переулок',
          наб: 'набережная',
          ш: 'шоссе',
        } as Record<string, string>
      )[abbr]!;
    },
  );
  return expanded.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function exactHouse(value: string) {
  const compact = normalize(value)
    .replace(/^(?:дом|д)\.?\s*(?=\d)/u, '')
    .replace(/корп(?:ус)?\.?/gu, 'к')
    .replace(/строение|стр\.?/gu, 'с')
    .replace(/литера|лит\./gu, 'лит')
    .replace(/[\s.]+/gu, '')
    .replace(/(\d)-([а-яa-z])(?=$|[/кс])/gu, '$1$2');
  return /^\d{1,5}[а-яa-z]?(?:(?:\/|к|с|лит)\d{1,5}[а-яa-z]?|лит[а-яa-z]){0,3}$/u.test(
    compact,
  )
    ? compact
    : undefined;
}

function searchParts(input: string) {
  const joined = normalize(input).replace(
    /,\s*(?=(?:(?:корпус|корп\.?|к\.?|строение|стр\.?|с\.?)\s*\d|(?:литера|лит\.)\s*[а-я]))/gu,
    ' ',
  );
  const parts = joined.split(',').map((part) => part.trim());
  // A standalone comma-separated house may precede the locality in a public query.
  for (let index = parts.length - 1; index >= 0; index--) {
    const house = exactHouse(parts[index]!);
    if (house)
      return {
        house,
        terms: streetTerms(parts.filter((_, i) => i !== index).join(' ')),
      };
  }
  // Without a comma, include every building suffix in the exact identifier.
  // Words after a street number (e.g. «улица 8 Марта») stay in the street name.
  for (let index = parts.length - 1; index >= 0; index--) {
    const part = parts[index]!;
    for (const match of part.matchAll(
      /(?:^|\s+)(?=(?:(?:дом|д)\.?\s*)?\d)/gu,
    )) {
      const start = match.index! + match[0].length;
      const house = exactHouse(part.slice(start));
      if (house)
        return {
          house,
          terms: streetTerms(
            parts
              .map((p, i) => (i === index ? part.slice(0, start) : p))
              .join(' '),
          ),
        };
    }
  }
  return { house: undefined, terms: streetTerms(input) };
}

// An explicit unit is not a house number. Preserve quarters, building suffixes
// and fractional house numbers such as «квартал 7, дом 8/2, корп. 3».
export function hasPrivateUnit(...parts: (string | null | undefined)[]) {
  const marker =
    /(?:^|[^\p{L}])(?:кв|кв-ра|квартир[аы]|ком|комн|комнат[аы])\.?(?:\s*[:–—-])?(?:\s*(?:№|#|номер|n(?:o\.?)?))?\s*\d/iu;
  return parts.some((part) => part && marker.test(part.normalize('NFKC')));
}

export function hasNumberedHouse(formatted: string, locality: string) {
  if (hasPrivateUnit(formatted, locality)) return false;
  const city = normalize(locality);
  const cityPrefix = /^(?:город|г\.?)\s+/u;
  const address = normalize(formatted)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.replace(cityPrefix, '') !== city)
    .join(', ');
  const streetAddress = address.replace(cityPrefix, '');
  const { house, terms } = searchParts(
    streetAddress.startsWith(city + ' ')
      ? streetAddress.slice(city.length).trim()
      : streetAddress,
  );
  return Boolean(
    house &&
    terms.some((term) => /\p{L}/u.test(term)) &&
    !/(?:^|[\s,])(?:оф(?:ис)?|пом(?:ещение)?)\.?\s*[№#]?\s*\d/u.test(address),
  );
}

// Compare the entire street, including ordinal numbers, and the complete
// house identifier. A prefix hit in the address index is not enough.
export function sameNumberedHouse(
  input: string,
  formatted: string,
  locality: string,
) {
  function key(value: string) {
    if (
      !hasNumberedHouse(value, locality) ||
      /\d[.\s]+\d/u.test(value.normalize('NFKC'))
    )
      return;
    const city = normalize(locality);
    const line = normalize(value).replace(/^(?:город\s+|г\.\s*|г\s+)/u, '');
    const street =
      line.startsWith(city + ',') || line.startsWith(city + ' ')
        ? line.slice(city.length).replace(/^[,\s]+/u, '')
        : line;
    const { house, terms: parsed } = searchParts(street);
    const terms: string[] = [...parsed];
    if (!house || terms.length < 1) return;
    if (/^(улица|переулок|бульвар|шоссе|набережная|проспект)$/u.test(terms[0]!))
      terms.push(terms.shift()!);
    return JSON.stringify([terms, house]);
  }
  const a = key(input);
  return a !== undefined && a === key(formatted);
}

const columns =
  'a.id,a.street,a.street_key,a.house,a.house_key,a.locality,a.region_code,a.longitude,a.latitude,a.levels,a.year,a.metro';

function offlineSuggestion(row: AddressRow) {
  const houseHints: {
    floors?: number;
    building_year?: number;
    metro?: string;
  } = {};
  if (row.levels !== null) houseHints.floors = row.levels;
  if (row.year !== null) houseHints.building_year = row.year;
  if (row.metro) houseHints.metro = row.metro;
  return {
    formatted: [row.locality, row.street, row.house].join(', '),
    locality: row.locality,
    regionCode: row.region_code,
    longitude: row.longitude,
    latitude: row.latitude,
    source: 'openstreetmap' as const,
    attribution: '© OpenStreetMap contributors · Geofabrik',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
    ...(Object.keys(houseHints).length ? { houseHints } : {}),
  };
}

export function reverseOfflineAddresses(
  file: string,
  { latitude, longitude }: { latitude: number; longitude: number },
  radiusMeters: number,
) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    if (
      db.prepare('PRAGMA user_version').get()?.user_version !== 1 ||
      !db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='address_rtree' AND type='table' AND sql LIKE '%USING rtree(%'",
        )
        .get()
    )
      return [];

    const radians = Math.PI / 180;
    const latitudeMargin = radiusMeters / 109000;
    const extreme = Math.min(90, Math.abs(latitude) + latitudeMargin);
    const longitudeMargin = Math.min(
      180,
      latitudeMargin / Math.cos(extreme * radians),
    );
    const west = longitude - longitudeMargin;
    const east = longitude + longitudeMargin;
    const bounds =
      longitudeMargin === 180
        ? [[-180, 180]]
        : west < -180
          ? [
              [west + 360, 180],
              [-180, east],
            ]
          : east > 180
            ? [
                [west, 180],
                [-180, east - 360],
              ]
            : [[west, east]];
    const query = db.prepare(
      `SELECT ${columns}
         FROM address_rtree r CROSS JOIN addresses a ON a.id=r.id
        WHERE r.min_lon <= ? AND r.max_lon >= ?
          AND r.min_lat <= ? AND r.max_lat >= ?`,
    );
    const distance = (row: AddressRow) =>
      addressDistanceMeters({ latitude, longitude }, row);
    const candidates = bounds
      .flatMap(([min, max]) =>
        query.all(
          max!,
          min!,
          latitude + latitudeMargin,
          latitude - latitudeMargin,
        ),
      )
      .map((row) => ({
        row: row as unknown as AddressRow,
        distance: distance(row as unknown as AddressRow),
      }))
      .sort((a, b) => a.distance - b.distance || a.row.id - b.row.id);
    const selected = new Map<string, ReturnType<typeof offlineSuggestion>>();
    for (const { row, distance } of candidates) {
      if (distance > radiusMeters) break;
      if (hasPrivateUnit(row.street, row.house, row.locality)) continue;
      if (!row.locality.trim() || !row.street.trim() || !exactHouse(row.house))
        continue;
      const key = [
        row.region_code,
        normalize(row.locality),
        row.street_key,
        row.house_key,
      ].join(',');
      if (!selected.has(key)) selected.set(key, offlineSuggestion(row));
      if (selected.size === 3) break;
    }
    return [...selected.values()];
  } finally {
    db.close();
  }
}

export function lookupOfflineAddresses(
  file: string,
  query: string,
  scope?: OfflineAddressScope,
) {
  const input = (scope?.address ?? query).trim();
  if (!input || input.length > 300) return [];
  if (hasPrivateUnit(query, input, scope?.locality)) return [];
  const { house, terms } = searchParts(
    input.replace(/^(?:город\s+|г\.\s*)/iu, ''),
  );
  if (terms.length > 32 || (!terms.length && !(house && scope?.locality)))
    return [];

  const values: SQLInputValue[] = [];
  const filters: string[] = [];
  if (terms.length) {
    // Each parameterized FTS token contains Unicode letters/digits only.
    const words = terms.map(
      (term, index) =>
        '"' +
        term +
        '"' +
        (!house && term.length >= 2 && index === terms.length - 1 ? '*' : ''),
    );
    if (house) words.push('house : "' + house + '"');
    for (const word of normalize(scope?.locality ?? '').match(
      /[\p{L}\p{N}]+/gu,
    ) ?? []) {
      words.push('locality : "' + word + '"');
    }
    filters.push('address_fts MATCH ?');
    values.push(words.join(' AND '));
  }
  if (scope?.regionCode) {
    filters.push('a.region_code=?');
    values.push(scope.regionCode);
  }
  if (scope?.locality?.trim()) {
    filters.push('a.locality_key=?');
    values.push(normalize(scope.locality));
  }
  if (house) {
    filters.push('a.house_key=?');
    values.push(house);
  }

  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    if (db.prepare('PRAGMA user_version').get()?.user_version !== 1) return [];
    const from = terms.length
      ? 'address_fts JOIN addresses a ON a.id=address_fts.rowid'
      : 'addresses a';
    const order =
      (terms.length ? 'bm25(address_fts),' : '') +
      '(a.levels IS NOT NULL) DESC,(a.year IS NOT NULL) DESC,a.street_key,length(a.house_key),a.house_key,a.id';
    const candidates = db
      .prepare(
        'SELECT ' +
          columns +
          ' FROM ' +
          from +
          ' WHERE ' +
          filters.join(' AND ') +
          ' ORDER BY ' +
          order +
          ' LIMIT 60',
      )
      .all(...values) as unknown as AddressRow[];
    const selected: AddressRow[] = [];
    for (const row of candidates) {
      if (hasPrivateUnit(row.street, row.house, row.locality)) continue;
      // A mapped building and its own address node can both appear in OSM.
      // Keep separately mapped entrances/houses at materially different coordinates.
      const near = selected.some(
        (existing) =>
          existing.region_code === row.region_code &&
          existing.locality === row.locality &&
          existing.street_key === row.street_key &&
          existing.house_key === row.house_key &&
          Math.abs(existing.latitude - row.latitude) < 0.00025 &&
          Math.abs(existing.longitude - row.longitude) *
            Math.cos((row.latitude * Math.PI) / 180) <
            0.00025,
      );
      if (!near) selected.push(row);
      if (selected.length === 12) break;
    }
    return selected.map(offlineSuggestion);
  } finally {
    db.close();
  }
}
