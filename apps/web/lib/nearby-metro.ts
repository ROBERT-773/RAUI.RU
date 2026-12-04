import stations from './metro-geography.json';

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
  const match = (value: string) =>
    value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const candidates = stations.filter(
    (item) => match(item.name) === match(name),
  );
  const local = candidates.filter(
    (item) => locality && match(item.city) === match(locality),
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
