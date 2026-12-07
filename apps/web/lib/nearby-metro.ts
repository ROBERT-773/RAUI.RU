import stations from './metro-geography.json';

export const stationNameKey = (name: string) =>
  name.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');

export function nearbyMetroStations(latitude: number, longitude: number) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return [];
  const radians = Math.PI / 180;
  const cosLatitude = Math.cos(latitude * radians);
  const closest = stations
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
  const unique = new Map<string, (typeof stations)[number]>();
  for (const { station } of closest) {
    const key = stationNameKey(station.name);
    if (!unique.has(key)) unique.set(key, station);
    if (unique.size === 12) break;
  }
  return [...unique.values()];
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
  latitude?: number,
  longitude?: number,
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
