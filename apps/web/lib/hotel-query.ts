export const hotelQueryLimit = 160;

const fold = (text: string) =>
  text.toLowerCase().normalize('NFKC').replaceAll('ё', 'е');
const clean = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function normalizeHotelQuery(input: string) {
  return clean(
    fold(input)
      .replace(/\bazimut\b/g, 'азимут')
      .replace(/\bcosmos\b/g, 'космос')
      .replace(/\bamaks\b/g, 'амакс')
      .replace(/\bmetropol\b/g, 'метрополь')
      .replace(
        /(?:санкт[\s-]*петербург|(?<!\p{L})спб(?!\p{L}))/gu,
        'петербург',
      ),
  );
}

function oneEdit(a: string, b: string) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] &&
        a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2))
    );
  }
  return a.length > b.length
    ? a.slice(i + 1) === b.slice(i)
    : a.slice(i) === b.slice(i + 1);
}

export function scoreHotelTerms(terms: string[], words: string[]) {
  let score = 0;
  for (const term of terms) {
    if (words.includes(term)) score += 10;
    else if (
      term.length >= 2 &&
      !/^\d+$/.test(term) &&
      words.some((word) => word.startsWith(term))
    )
      score += 5;
    else if (words.some((word) => oneEdit(term, word))) score++;
    else return null;
  }
  return score;
}

export type HotelSearchEntry = {
  slug: string;
  name: string;
  city: string;
  citySlug: string;
  address: string;
};

export type HotelSuggestion =
  | { kind: 'city' | 'hotel'; href: string; label: string; detail?: string }
  | {
      kind: 'address';
      href: string;
      label: string;
      detail: string;
      query: string;
    };

function suggestionWords(text: string) {
  return [
    ...normalizeHotelQuery(text).split(' '),
    ...clean(fold(text)).split(' '),
  ];
}

export function indexHotelSuggestions(entries: readonly HotelSearchEntry[]) {
  return entries.map((entry) => {
    const cityWords = suggestionWords(entry.city);
    const addressWords = suggestionWords(entry.address);
    return {
      entry,
      cityWords,
      addressWords,
      hotelWords: [
        ...suggestionWords(entry.name),
        ...cityWords,
        ...addressWords,
      ],
    };
  });
}

function addressQuery(entry: HotelSearchEntry) {
  const city = normalizeHotelQuery(entry.city);
  const address = normalizeHotelQuery(entry.address);
  const scoped = ` ${address} `.includes(` ${city} `)
    ? entry.address
    : entry.city + ', ' + entry.address;
  return scoped.length <= hotelQueryLimit
    ? scoped
    : scoped
        .slice(0, hotelQueryLimit)
        .replace(/\s+\S*$/, '')
        .trimEnd();
}

export function suggestHotels(
  index: ReturnType<typeof indexHotelSuggestions>,
  query: string,
  searchPath: string,
): HotelSuggestion[] {
  const normalized = normalizeHotelQuery(query.slice(0, hotelQueryLimit));
  if (normalized.length < 2) return [];
  const terms = normalized.split(' ');
  const suggestions: { suggestion: HotelSuggestion; score: number }[] = [];
  const seenCities = new Set<string>();
  const seenAddresses = new Set<string>();
  for (const { entry, cityWords, addressWords, hotelWords } of index) {
    if (searchPath === '/hotels' && !seenCities.has(entry.citySlug)) {
      seenCities.add(entry.citySlug);
      const score = scoreHotelTerms(terms, cityWords);
      if (score !== null)
        suggestions.push({
          suggestion: {
            kind: 'city',
            label: entry.city,
            href: '/hotels/cities/' + entry.citySlug,
          },
          score,
        });
    }

    const score = scoreHotelTerms(terms, hotelWords);
    if (score !== null)
      suggestions.push({
        suggestion: {
          kind: 'hotel',
          label: entry.name,
          detail: entry.address,
          href: '/hotels/' + entry.slug,
        },
        score:
          score + (normalizeHotelQuery(entry.name) === normalized ? 100 : 0),
      });

    if (
      !entry.address ||
      !terms.some((term) => scoreHotelTerms([term], cityWords) === null)
    )
      continue;
    const addressScore = scoreHotelTerms(terms, [
      ...cityWords,
      ...addressWords,
    ]);
    if (addressScore === null) continue;
    const fullQuery = addressQuery(entry);
    const href =
      searchPath +
      '?' +
      new URLSearchParams({ q: fullQuery }) +
      '#hotel-results';
    if (seenAddresses.has(href)) continue;
    seenAddresses.add(href);
    suggestions.push({
      suggestion: {
        kind: 'address',
        label: entry.address,
        detail: entry.name,
        query: fullQuery,
        href,
      },
      score: addressScore,
    });
  }
  suggestions.sort(
    (a, b) =>
      b.score - a.score ||
      a.suggestion.label.localeCompare(b.suggestion.label, 'ru'),
  );
  const groupLimit = { city: 2, hotel: 4, address: 3 } as const;
  return (['city', 'hotel', 'address'] as const).flatMap((kind) =>
    suggestions
      .filter(({ suggestion }) => suggestion.kind === kind)
      .slice(0, groupLimit[kind])
      .map(({ suggestion }) => suggestion),
  );
}
