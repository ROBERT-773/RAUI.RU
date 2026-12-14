import { listingAttributeValue } from './labels';

const propertyNames: Readonly<Record<string, string>> = {
  apartment: 'Квартира',
  secondary: 'Квартира',
  new_build: 'Квартира в новостройке',
  aparthotel: 'Апартаменты',
  room: 'Комната',
  house: 'Дом',
  townhouse: 'Таунхаус',
  land: 'Участок',
  commercial: 'Коммерческая недвижимость',
  parking: 'Гараж или машино-место',
  garage: 'Гараж',
};

// Old fixtures used UUIDs with the digits mapped to g–p to avoid phone detection.
const technicalId = /\b[\da-z]{8}-(?:[\da-z]{4}-){3}[\da-z]{12}\b/i;

export function listingDraftHeading(
  title: string | null | undefined,
  category: string | undefined,
  address: string | undefined,
  rooms: unknown,
  parkingUnitType?: unknown,
): string {
  const name = title?.trim();
  if (name && !technicalId.test(name)) return name;
  const type =
    category === 'parking' &&
    typeof parkingUnitType === 'string' &&
    ['garage', 'box', 'parking_space'].includes(parkingUnitType)
      ? listingAttributeValue('parking_unit_type', parkingUnitType)
      : category && Object.hasOwn(propertyNames, category)
        ? propertyNames[category]
        : undefined;
  const roomCount =
    typeof rooms === 'number' || typeof rooms === 'string'
      ? String(rooms).trim()
      : '';
  const apartment =
    category === 'apartment' ||
    category === 'secondary' ||
    category === 'new_build';
  const label =
    apartment && /^\d+$/.test(roomCount)
      ? Number(roomCount) === 0
        ? 'Студия'
        : roomCount + '-комнатная квартира'
      : type;
  const location = address?.trim();
  if (location && !technicalId.test(location))
    return [label ?? 'Черновик', location].join(' · ');
  return label || 'Черновик объявления';
}
