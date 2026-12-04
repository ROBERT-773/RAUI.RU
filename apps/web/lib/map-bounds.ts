import type { SearchDefinition } from '@raui/types/product';

type Bounds = NonNullable<SearchDefinition['bounds']>;
export interface ResultMapView {
  center: [number, number];
  zoom: number;
  bounds: [number, number, number, number];
}

export const priceMarkerWidth = 150;
const allLocations: Bounds = [-180, -90, 180, 90];
const countryOverview: Bounds = [19, 41, 180, 82];
// Familiar starting views for an empty catalogue, never geographic search filters.
// For regions without curated views, frame the largest continuous land area.
// Source: Natural Earth 1:10m Admin 1 (v5.1.2), public domain.
// https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/
const emptyViewports: Partial<Record<string, Bounds>> = {
  adygea: [38.6, 43.7, 40.9, 45.4],
  altai_krai: [77.8, 50.0, 87.4, 54.2],
  altai_republic: [83.8, 49.0, 89.9, 52.7],
  amur: [119.1, 48.5, 135.5, 57.4],
  arkhangelsk: [35.3, 60.4, 51.0, 66.8],
  astrakhan: [44.8, 45.4, 49.5, 49.0],
  bashkortostan: [52.9, 51.3, 60.3, 56.8],
  belgorod: [35.1, 49.7, 39.5, 51.5],
  bryansk: [31.1, 51.7, 35.5, 54.2],
  buryatia: [97.9, 49.7, 117.6, 57.5],
  chechnya: [44.7, 42.4, 46.8, 44.1],
  chelyabinsk: [56.9, 51.8, 63.6, 56.6],
  chukotka: [156.9, 61.5, 180, 70.5],
  chuvashia: [45.8, 54.5, 48.5, 56.4],
  dagestan: [44.9, 41.0, 48.8, 45.2],
  ingushetia: [44.4, 42.5, 45.3, 43.7],
  irkutsk: [94.8, 50.6, 120.0, 64.8],
  ivanovo: [39.2, 56.3, 44.1, 57.8],
  jewish: [130.3, 47.5, 135.2, 49.6],
  kabardino_balkaria: [42.2, 42.8, 44.6, 44.1],
  kaliningrad: [19.4, 54.3, 23.0, 55.4],
  kalmykia: [41.4, 44.6, 47.8, 48.4],
  kaluga: [33.2, 53.1, 37.4, 55.4],
  kamchatka: [154.8, 50.3, 175.2, 65.5],
  karachay_cherkessia: [40.6, 43.1, 42.8, 44.6],
  karelia: [28.9, 60.4, 38.3, 66.9],
  kemerovo: [84.2, 52.0, 89.7, 57.0],
  khabarovsk: [129.8, 46.0, 147.8, 63.2],
  khakassia: [87.6, 51.1, 92.0, 55.6],
  khanty_mansi: [58.2, 58.3, 87.0, 66.0],
  kirov: [46.0, 55.8, 54.2, 61.3],
  komi: [44.6, 58.8, 67.0, 68.8],
  kostroma: [40.1, 57.1, 47.9, 59.8],
  krasnodar: [36.3, 43.2, 42.0, 47.0],
  krasnoyarsk: [77.2, 50.8, 115.2, 78.7],
  kurgan: [61.7, 54.0, 69.0, 57.0],
  kursk: [33.9, 50.8, 38.7, 52.5],
  leningrad: [27.4, 58.3, 36.0, 61.5],
  lipetsk: [37.6, 51.8, 40.9, 53.7],
  magadan: [144.0, 58.5, 164.2, 66.7],
  mari_el: [45.4, 55.7, 50.4, 57.4],
  mordovia: [42.0, 53.6, 47.0, 55.3],
  moscow: [37.3, 55.5, 37.9, 56.0],
  moscow_oblast: [34.9, 54.2, 40.3, 57.0],
  murmansk: [27.9, 65.9, 41.9, 70.2],
  nenets: [42.4, 65.6, 66.5, 70.1],
  nizhny_novgorod: [41.5, 54.3, 48.0, 58.3],
  north_ossetia: [43.3, 42.5, 45.0, 43.9],
  novgorod: [29.4, 56.8, 36.5, 59.6],
  novosibirsk: [74.7, 53.1, 85.5, 57.4],
  omsk: [70.1, 53.2, 76.6, 58.8],
  orenburg: [50.3, 50.3, 62.1, 54.6],
  oryol: [34.6, 51.8, 38.2, 53.8],
  penza: [41.9, 52.2, 47.2, 54.1],
  perm: [51.5, 55.9, 59.8, 61.9],
  primorsky: [130.0, 42.0, 139.4, 48.7],
  pskov: [27.1, 55.4, 31.7, 59.2],
  rostov: [37.9, 45.7, 44.6, 50.4],
  ryazan: [38.5, 53.2, 42.9, 55.5],
  saint_petersburg: [29.4, 59.6, 31.0, 60.3],
  sakha: [103.5, 54.8, 164.9, 74.7],
  sakhalin: [141.5, 45.6, 144.9, 54.8],
  samara: [47.7, 51.6, 52.7, 54.8],
  saratov: [42.1, 49.7, 51.1, 53.0],
  smolensk: [30.6, 53.3, 35.6, 56.2],
  stavropol: [40.6, 43.5, 45.9, 46.4],
  sverdlovsk: [56.9, 55.8, 66.6, 62.3],
  tambov: [39.8, 51.5, 43.4, 54.0],
  tatarstan: [46.9, 53.8, 54.5, 56.8],
  tomsk: [74.5, 55.4, 89.9, 61.3],
  tula: [35.8, 52.8, 39.1, 55.0],
  tuva: [88.3, 49.5, 99.7, 53.9],
  tver: [30.5, 55.5, 38.6, 59.0],
  tyumen: [64.4, 54.9, 75.6, 60.2],
  udmurtia: [51.0, 55.7, 54.6, 58.7],
  ulyanovsk: [45.6, 52.4, 50.5, 55.0],
  vladimir: [38.1, 55.0, 43.2, 56.9],
  volgograd: [40.9, 47.3, 47.7, 51.4],
  vologda: [34.2, 58.3, 47.6, 61.8],
  voronezh: [37.9, 49.4, 43.1, 52.2],
  yamalo_nenets: [61.1, 61.8, 86.9, 73.4],
  yaroslavl: [37.2, 56.4, 41.3, 59.1],
  zabaykalsky: [107.2, 48.8, 122.7, 58.8],
};

export function emptyMapBounds(regionCode: string | undefined): Bounds {
  return regionCode && Object.hasOwn(emptyViewports, regionCode)
    ? emptyViewports[regionCode]!
    : countryOverview;
}

export function constrainViewport([west, south, east, north]: Bounds): Bounds {
  const width = Math.min(360, Math.max(0.00001, east - west));
  const height = Math.min(180, Math.max(0.00001, north - south));
  const left = Math.max(-180, Math.min(180 - width, west));
  const bottom = Math.max(-90, Math.min(90 - height, south));
  return [left, bottom, left + width, bottom + height];
}

// The camera bounds stored in older polygon links only describe their map viewport.
export function searchAreaDefinition(
  definition: SearchDefinition,
): SearchDefinition {
  if (!definition.polygon?.length || !definition.bounds) return definition;
  const result = { ...definition };
  delete result.bounds;
  return result;
}

export function searchMapBounds(definition: SearchDefinition): Bounds {
  if (definition.bounds) return definition.bounds;
  if (!definition.polygon?.length) return allLocations;
  const xs = definition.polygon.map(([longitude]) => longitude);
  const ys = definition.polygon.map(([, latitude]) => latitude);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function fitResultExtent(
  [west, south, east, north]: Bounds,
  viewportWidth: number,
): Bounds {
  // Give a single address a neighbourhood-sized viewport; keep outlying results visible.
  const markerMargin = priceMarkerWidth / 2 + 4; // Include the keyboard focus outline.
  const availableWidth = viewportWidth - 2 * markerMargin;
  const sideFraction =
    availableWidth > 0 ? Math.max(0.1, markerMargin / availableWidth) : 0.1;
  const dx = Math.max((east - west) * sideFraction, 0.012);
  const dy = Math.max((north - south) * 0.1, 0.008);
  return [
    Math.max(-180, west - dx),
    Math.max(-90, south - dy),
    Math.min(180, east + dx),
    Math.min(90, north + dy),
  ];
}
