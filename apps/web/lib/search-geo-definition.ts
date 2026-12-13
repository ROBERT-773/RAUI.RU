import {
  maxGeoAreas,
  maxSearchDistricts,
  normalizeGeoAreas,
  type SearchDistrict,
  type SearchGeoArea,
} from '@raui/types/product';

const regionCodePattern = /^[a-z][a-z0-9_]{0,49}$/;
const districtTextPattern = /^[^\p{Cc}]+$/u;

function readDistrict(value: unknown): SearchDistrict | undefined {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2)
    return;
  const { locality, district } = value as Partial<SearchDistrict>;
  if (typeof locality !== 'string' || typeof district !== 'string') return;
  const pair = { locality: locality.trim(), district: district.trim() };
  if (
    [pair.locality, pair.district].every(
      (text) => text.length <= 150 && districtTextPattern.test(text),
    )
  )
    return pair;
}

export function readSearchGeoAreas(
  value: unknown,
): SearchGeoArea[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > maxGeoAreas)
    return;
  const areas: SearchGeoArea[] = [];
  let districtCount = 0;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return;
    const { regionCode, districts } = entry as Partial<SearchGeoArea>;
    if (
      Object.keys(entry).some(
        (key) => key !== 'regionCode' && key !== 'districts',
      ) ||
      typeof regionCode !== 'string' ||
      !regionCodePattern.test(regionCode)
    )
      return;
    if (districts === undefined) {
      areas.push({ regionCode });
      continue;
    }
    if (!Array.isArray(districts) || !districts.length) return;
    districtCount += districts.length;
    if (districtCount > maxSearchDistricts) return;
    const pairs = districts.map(readDistrict);
    if (!pairs.every((pair): pair is SearchDistrict => pair !== undefined))
      return;
    areas.push({ regionCode, districts: pairs });
  }
  return normalizeGeoAreas(areas);
}
