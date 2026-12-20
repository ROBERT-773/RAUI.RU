import stations from './metro-geography.json';

export const stationNameKey = (name: string) =>
  name.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');

function stationsByDistance(latitude: number, longitude: number) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return [];
  const radians = Math.PI / 180;
  const cosLatitude = Math.cos(latitude * radians);
  return stations
    .map((station) => {
      const sinLat = Math.sin(((station.lat - latitude) * radians) / 2);
      const sinLon = Math.sin(((station.lng - longitude) * radians) / 2);
      const halfChord =
        sinLat ** 2 +
        cosLatitude * Math.cos(station.lat * radians) * sinLon ** 2;
      return {
        station,
        distance: 12_742 * Math.asin(Math.sqrt(Math.min(1, halfChord))),
      };
    })
    .filter(({ distance }) => distance <= 8)
    .sort((a, b) => a.distance - b.distance);
}

export function nearbyMetroStations(latitude: number, longitude: number) {
  const unique = new Map<string, (typeof stations)[number]>();
  for (const { station } of stationsByDistance(latitude, longitude)) {
    const key = stationNameKey(station.name);
    if (!unique.has(key)) unique.set(key, station);
    if (unique.size === 12) break;
  }
  return [...unique.values()];
}

export function nearbyListingStations(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return [];

  const nearby = stationsByDistance(latitude, longitude);
  const metro = nearby.filter(
    ({ station, distance }) => !/^МЦ[ДК]/.test(station.line) && distance <= 6,
  );
  const mcd = nearby.find(
    ({ station, distance }) =>
      station.line.startsWith('МЦД-') && distance <= 2.5,
  );
  const nearestMetro = metro[0]?.distance ?? Infinity;
  const options = new Map<string, (typeof nearby)[number]>();
  const includeMcd = mcd && (nearestMetro > 1.5 || mcd.distance < nearestMetro);
  const metroLimit = includeMcd ? 2 : 3;
  for (const item of metro) {
    if (options.size === metroLimit) break;
    const key = stationNameKey(item.station.name);
    if (!options.has(key)) options.set(key, item);
  }
  const selected = [...options.values()];
  if (includeMcd) selected.push(mcd);
  return selected
    .sort((a, b) => a.distance - b.distance)
    .map(({ station }) => station);
}

export function listingStationLabel(
  name: string,
  lines: readonly { line: string }[],
) {
  if (lines.length && lines.every(({ line }) => line.startsWith('МЦД-')))
    return 'МЦД ' + name;
  return 'Метро ' + name;
}

// Coordinates and line colours from the public HH metro directory for Moscow and St Petersburg.
export function nearestMetro(latitude: number, longitude: number) {
  const rad = Math.PI / 180;
  let nearest: (typeof stations)[number] | undefined;
  let closest = 8; // Only suggest a station near the property, even outside the city boundary.
  for (const station of stations) {
    const dy = (station.lat - latitude) * 111.2;
    const dx = (station.lng - longitude) * 111.2 * Math.cos(latitude * rad);
    const km = Math.hypot(dx, dy);
    if (km < closest) {
      nearest = station;
      closest = km;
    }
  }
  return nearest;
}
export const stationNames = [
  ...new Set(stations.map((station) => station.name)),
].sort((a, b) => a.localeCompare(b, 'ru'));

export function stationLines(
  name: string,
  locality?: string,
  latitude?: number | null,
  longitude?: number | null,
) {
  const candidates = stations.filter(
    (item) => stationNameKey(item.name) === stationNameKey(name),
  );
  const local = candidates.filter(
    (item) =>
      locality && stationNameKey(item.city) === stationNameKey(locality),
  );
  if (local.length) return local;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
  return candidates.filter(
    (item) =>
      Math.hypot(
        (item.lat - latitude!) * 111.2,
        (item.lng - longitude!) * 111.2 * Math.cos((latitude! * Math.PI) / 180),
      ) <= 80,
  );
}
