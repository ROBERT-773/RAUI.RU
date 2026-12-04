import 'server-only';
import type { SearchDefinition } from '@raui/types/product';
import directory from '../content/hotels.json';
import photographs from '../content/hotel-photos.json';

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

function normalize(input: string) {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replaceAll('ё', 'е')
    .replace(/\bazimut\b/g, 'азимут')
    .replace(/\bcosmos\b/g, 'космос')
    .replace(/\bamaks\b/g, 'амакс')
    .replace(/\bmetropol\b/g, 'метрополь')
    .replace(/(?:санкт[\s-]*петербург|(?<!\p{L})спб(?!\p{L}))/gu, 'петербург')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
const searchable = hotels.map((hotel) => {
  const name = normalize(hotel.name);
  const city = normalize(hotel.city);
  return {
    hotel,
    name,
    city,
    words: Array.from(
      new Set((name + ' ' + city + ' ' + normalize(hotel.address)).split(' ')),
    ),
  };
});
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

export function searchHotels(query: string, citySlug?: string) {
  const q = normalize(query.slice(0, 160));
  const terms = q.split(' ').filter(Boolean);
  const hits: { hotel: Hotel; score: number }[] = [];
  for (const item of searchable) {
    if (citySlug && item.hotel.citySlug !== citySlug) continue;
    let score = 0;
    let match = true;
    for (const term of terms) {
      if (item.words.includes(term)) score += 10;
      else if (
        term.length >= 2 &&
        !/^\d+$/.test(term) &&
        item.words.some((word) => word.startsWith(term))
      )
        score += 5;
      else if (item.words.some((word) => oneEdit(term, word))) score++;
      else {
        match = false;
        break;
      }
    }
    if (!match) continue;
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
