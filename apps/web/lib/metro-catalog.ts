import catalogue from './metro-stations.json';
import geography from './metro-geography.json';

const cityRegions = new Map([
  ['москва', 'moscow'],
  ['санкт-петербург', 'saint_petersburg'],
]);
const normalize = (value: string) =>
  value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');

const metroRegions = ['moscow', 'saint_petersburg'] as const;
type MetroRegion = (typeof metroRegions)[number];

function schematicStations(regionCode: MetroRegion) {
  return catalogue[regionCode].flatMap(({ id, name: line, color, stations }) =>
    stations.map((name) => ({
      id: `${regionCode}:${id}:${name}`,
      name,
      line,
      color,
      regionCode,
    })),
  );
}

const diameters = geography
  .filter(({ city, line }) => city === 'Москва' && /^МЦД-[1-4]$/u.test(line))
  .map(({ name, line, color }) => ({
    id: `moscow:mcd-${line.slice(-1)}:${name}`,
    name,
    line,
    color,
    regionCode: 'moscow',
  }));

const stationsByRegion = {
  moscow: [...schematicStations('moscow'), ...diameters],
  moscow_oblast: diameters.map((station) => ({
    ...station,
    regionCode: 'moscow_oblast',
  })),
  saint_petersburg: schematicStations('saint_petersburg'),
};

function scopedStations(region?: string) {
  if (
    region === 'moscow' ||
    region === 'moscow_oblast' ||
    region === 'saint_petersburg'
  )
    return stationsByRegion[region];
  return [];
}

export function metroStationColor(region: string | undefined, station: string) {
  const name = normalize(station);
  return scopedStations(region).find(
    (candidate) => normalize(candidate.name) === name,
  )?.color;
}

export function metroSuggestions(
  region: string | undefined,
  city: string | undefined,
  query: string,
  includeAllRegions = false,
) {
  const locality = normalize(city ?? '');
  const cityRegion = cityRegions.get(locality);
  if (locality && !cityRegion && region !== 'moscow_oblast') return [];
  if (cityRegion && region && cityRegion !== region) return [];
  const key = region ?? cityRegion;
  const stations =
    !key && includeAllRegions
      ? metroRegions.flatMap((code) => stationsByRegion[code])
      : scopedStations(key);
  const prefix = normalize(query);
  return stations
    .filter(({ name }) => normalize(name).startsWith(prefix))
    .sort((left, right) => left.name.localeCompare(right.name, 'ru'))
    .slice(0, 12);
}
