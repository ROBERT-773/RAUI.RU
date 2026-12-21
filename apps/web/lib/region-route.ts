import type { SearchDefinition } from '@raui/types/product';
import { apartmentSaleGroup } from './search-category';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from './search-url-definition';

export type RegionChoice = { code: string; locality?: string };
export type RegionOption = { code: string; name: string };

function samePlace(
  choice: RegionChoice,
  region: string | null | undefined,
  city: string | null | undefined,
) {
  // "All regions" is an explicit reset, even for an unscoped metro search.
  return (
    !!choice.code &&
    choice.code !== 'all' &&
    choice.code === region &&
    (choice.locality ?? '') === (city ?? '')
  );
}

export function replaceRegion(
  definition: SearchDefinition,
  choice: RegionChoice,
) {
  const next = { ...definition };
  delete next.cursor;
  if (
    !definition.geoAreas &&
    samePlace(choice, definition.regionCode, definition.locality)
  )
    return next;
  const code = choice.code === 'all' ? '' : choice.code;
  if (!code || definition.regionCode !== code) delete next.developerId;
  for (const key of [
    'regionCode',
    'locality',
    'district',
    'districts',
    'geoAreas',
    'metroStations',
    'ruralPath',
    'nearby',
    'travelTime',
    'bounds',
    'polygon',
    'complexId',
  ] as const)
    delete next[key];
  if (next.attributes) {
    next.attributes = { ...next.attributes };
    for (const key of [
      'metro',
      'metro_walk_minutes',
      'metro_transit_minutes',
      'okrug',
      'highway',
      'highway_distance',
    ])
      delete next.attributes[key];
    if (!Object.keys(next.attributes).length) delete next.attributes;
  }
  if (code) {
    next.regionCode = code;
    if (choice.locality) next.locality = choice.locality;
  }
  return next;
}

export function regionHref(choice: RegionChoice, path = '/', search = '') {
  const previous = new URLSearchParams(search);
  const result = new URLSearchParams({ region: choice.code || 'all' });
  if (choice.locality && choice.code && choice.code !== 'all')
    result.set('locality', choice.locality);
  if (path === '/search') {
    const decoded = decodeSearchDefinition(previous.get('definition') ?? '');
    if (decoded)
      result.set(
        'definition',
        encodeSearchDefinition(replaceRegion(decoded, choice)),
      );
    else if (
      samePlace(choice, previous.get('region'), previous.get('locality'))
    ) {
      for (const station of previous.getAll('metro'))
        result.append('metro', station);
    }
    for (const name of [
      'deal',
      'category',
      'categoryGroup',
      'budget',
      'moveInMax',
      'noCommission',
      'sellerType',
      'q',
      'longRentDuration',
      'filters',
      'mode',
    ]) {
      const value = previous.get(name);
      if (value && (!decoded || name === 'filters' || name === 'mode'))
        result.set(name, value);
    }
  } else {
    const catalog = /^\/(?:moskva\/)?(kupit|snyat)(-kvartiru)?(?:-|\/|$)/.exec(
      path,
    );
    if (catalog) {
      const sale = catalog[1] === 'kupit';
      result.set('deal', sale ? 'sale' : 'long_rent');
      if (catalog[2]) {
        if (sale) result.set('categoryGroup', apartmentSaleGroup);
        else result.set('category', 'apartment');
      }
    }
  }
  return '/search?' + result.toString();
}
