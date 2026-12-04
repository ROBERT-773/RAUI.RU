import type { SearchDefinition } from '@raui/types/product';
import stationNames from './metro-url-stations-v1.json';

// IDs are positions in this immutable v1 dictionary. New catalogue names travel as literals.
const ids = new Map(stationNames.map((name, id) => [name, id]));

export function encodeSearchDefinition(definition: SearchDefinition): string {
  const { metroStations, ...rest } = definition;
  if (!Array.isArray(metroStations) || metroStations.length < 8)
    return JSON.stringify(definition);
  return JSON.stringify({
    ...rest,
    metroV1: metroStations.map((name) => ids.get(name) ?? name),
  });
}

export function decodeSearchDefinition(
  text: string,
): SearchDefinition | undefined {
  if (text.length > 16000) return;
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (!Object.hasOwn(value, 'metroV1')) return value;
    const { metroV1, ...definition } = value;
    if (!Array.isArray(metroV1) || !metroV1.length || metroV1.length > 300)
      return;
    const names: string[] = [];
    for (const code of metroV1) {
      const name =
        typeof code === 'number' && Number.isInteger(code)
          ? stationNames[code]
          : code;
      if (typeof name !== 'string' || !name.trim() || name.length > 150) return;
      names.push(name);
    }
    return { ...definition, metroStations: names };
  } catch {
    return;
  }
}
