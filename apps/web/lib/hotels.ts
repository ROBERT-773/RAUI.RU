import 'server-only';
import type { SearchDefinition } from '@raui/types/product';
import directory from '../content/hotels.json';
import photographs from '../content/hotel-photos.json';
import {
  hotelQueryLimit,
  normalizeHotelQuery,
  scoreHotelTerms,
  type HotelSearchEntry,
} from './hotel-query';

type SourceRecord = {
  slug: string;
  name: string;
  city: string;
  operator: string;
  source: string;
  website: string;
  address: string;
  phone: string;
  point?: number[];
  register?: string;
  gallery?: string;
};
type Point = [latitude: number, longitude: number];
export type Hotel = Omit<SourceRecord, 'point'> & {
  point: Point | undefined;
  citySlug: string;
  path: string;
  photo?: (typeof photographs)[number] | undefined;
};
export const hotelDataDate = directory.checked;
const cyrillic = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
const latin =
  'a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya'.split(
    ' ',
  );
function cityKey(city: string) {
  return Array.from(
    city.toLowerCase(),
    (letter) => latin[cyrillic.indexOf(letter)] ?? letter,
  )
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
const photos = new Map(photographs.map((item) => [item.slug, item] as const));
function coordinates(value: number[] | undefined): Point | undefined {
  const [latitude, longitude] = value ?? [];
  if (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
  ) {
    return [latitude, longitude];
  }
}
export const hotels: Hotel[] = (directory.hotels as SourceRecord[]).map(
  (hotel) => ({
    ...hotel,
    point: coordinates(hotel.point),
    citySlug: cityKey(hotel.city),
    path: '/hotels/' + hotel.slug,
    photo: photos.get(hotel.slug),
  }),
);
const byId = new Map(hotels.map((hotel) => [hotel.slug, hotel] as const));
export function findHotel(slug: string) {
  return byId.get(slug);
}

const cities = new Map<string, { slug: string; name: string; count: number }>();
for (const hotel of hotels) {
  const current = cities.get(hotel.citySlug);
  if (current) current.count++;
  else
    cities.set(hotel.citySlug, {
      slug: hotel.citySlug,
      name: hotel.city,
      count: 1,
    });
}
export const hotelCities = [...cities.values()].sort((a, b) =>
  a.name.localeCompare(b.name, 'ru'),
);
export function findHotelCity(slug: string) {
  return cities.get(slug);
}

const suggestionEntries: HotelSearchEntry[] = hotels.map(
  ({ slug, name, city, citySlug, address }) => ({
    slug,
    name,
    city,
    citySlug,
    address,
  }),
);

export function hotelSuggestionEntries(citySlug?: string) {
  return citySlug
    ? suggestionEntries.filter((entry) => entry.citySlug === citySlug)
    : suggestionEntries;
}

const searchable = hotels.map((hotel) => {
  const name = normalizeHotelQuery(hotel.name);
  const city = normalizeHotelQuery(hotel.city);
  return {
    hotel,
    name,
    city,
    words: Array.from(
      new Set(
        (name + ' ' + city + ' ' + normalizeHotelQuery(hotel.address)).split(
          ' ',
        ),
      ),
    ),
  };
});
export function searchHotels(query: string, citySlug?: string) {
  const q = normalizeHotelQuery(query.slice(0, hotelQueryLimit));
  const terms = q.split(' ').filter(Boolean);
  const hits: { hotel: Hotel; score: number }[] = [];
  for (const item of searchable) {
    if (citySlug && item.hotel.citySlug !== citySlug) continue;
    let score = scoreHotelTerms(terms, item.words);
    if (score === null) continue;
    if (q && item.name === q) score += 100;
    if (q && item.city === q) score += 20;
    hits.push({ hotel: item.hotel, score });
  }
  return hits
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(Boolean(b.hotel.photo)) - Number(Boolean(a.hotel.photo)) ||
        a.hotel.name.localeCompare(b.hotel.name, 'ru') ||
        a.hotel.slug.localeCompare(b.hotel.slug),
    )
    .map((hit) => hit.hotel);
}

const radians = Math.PI / 180;
export function nearbyHotels(longitude: number, latitude: number) {
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return [];
  const ranked: { hotel: Hotel; km: number }[] = [];
  for (const hotel of hotels) {
    if (!hotel.point) continue;
    const [lat, lon] = hotel.point;
    const h =
      Math.sin(((lat - latitude) * radians) / 2) ** 2 +
      Math.cos(latitude * radians) *
        Math.cos(lat * radians) *
        Math.sin(((lon - longitude) * radians) / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    if (km <= 5) ranked.push({ hotel, km });
  }
  return ranked.sort((a, b) => a.km - b.km).slice(0, 3);
}

export function hotelSearchBounds([lat, lon]: Point): NonNullable<
  SearchDefinition['bounds']
> {
  // A square extending approximately 2 km from the hotel along each axis.
  const dy = 2 / 111.2,
    dx = dy / Math.cos(lat * radians);
  return [
    Math.max(-180, lon - dx),
    Math.max(-90, lat - dy),
    Math.min(180, lon + dx),
    Math.min(90, lat + dy),
  ].map((value) => Number(value.toFixed(6))) as NonNullable<
    SearchDefinition['bounds']
  >;
}
export function phoneText(phone: string) {
  return phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 $1 $2-$3-$4');
}
