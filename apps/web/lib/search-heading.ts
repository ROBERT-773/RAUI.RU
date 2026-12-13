import type { SearchDefinition } from '@raui/types/product';
import regionNames from '../content/region-catalog-names.json';
import { searchCategories } from './labels';
import { apartmentSaleGroup, normalizeSearchCategory } from './search-category';

const cityLocations = new Map([
  ['москва', regionNames.moscow.location],
  ['санкт-петербург', regionNames.saint_petersburg.location],
]);

const clean = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

export function searchHeading(definition: SearchDefinition): string {
  const category = searchCategories.find(
    ({ code }) => code === definition.category,
  );
  const object =
    normalizeSearchCategory(definition).categoryGroup === apartmentSaleGroup
      ? 'квартир в новостройках и на вторичном рынке'
      : (category?.genitive ?? 'недвижимости');
  const { dealType } = definition;
  let heading = category?.label ?? 'Недвижимость';
  if (dealType === 'sale') heading = 'Продажа ' + object;
  if (dealType === 'long_rent') heading = 'Аренда ' + object;
  if (dealType === 'short_rent') heading = 'Посуточная аренда ' + object;

  const city = clean(definition.locality);
  const region = clean(definition.regionCode);
  const location = city
    ? cityLocations.get(city.toLowerCase())
    : Object.hasOwn(regionNames, region)
      ? regionNames[region as keyof typeof regionNames].location
      : '';
  const selected = [
    ...new Set(
      [
        clean(definition.district),
        ...(definition.districts ?? []).map(clean),
      ].filter(Boolean),
    ),
  ];
  const metro = clean(definition.attributes?.metro);
  const query = clean(definition.q);
  const geography = [
    location,
    selected.length === 1
      ? 'в районе ' + selected[0]
      : selected.length > 1
        ? 'в выбранных районах (' + selected.length + ')'
        : '',
    metro && 'рядом с метро «' + metro + '»',
  ]
    .filter(Boolean)
    .join(', ');
  if (geography) heading += ' ' + geography;
  if (dealType === 'long_rent') heading += ' на длительный срок';
  if (query) heading += ' по запросу «' + query + '»';
  if (city && !location) heading += ' · ' + city;
  return heading === 'Недвижимость' ? 'Расширенный поиск' : heading;
}
