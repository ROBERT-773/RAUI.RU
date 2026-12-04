import type { RuralCatalogPage, RuralCatalogLink } from '@raui/types/product';
import places from './rural-places.json';

const categories = ['house', 'townhouse', 'land'];
type Offer = 'whole' | 'part';
export type RuralNode = {
  key: string;
  name: string;
  kind: string;
  regionCode: string | null;
  areas: string[];
  cities: string[];
  categories: string[];
  offer: Offer | null;
  street: string | null;
  number: string | null;
  pattern: string | null;
  shared: boolean;
  parent: RuralNode | null;
  children: RuralNode[];
};
const root: RuralNode = {
  key: '/',
  name: 'Дома, дачи и участки',
  kind: 'root',
  regionCode: null,
  areas: [],
  cities: [],
  categories,
  offer: null,
  street: null,
  number: null,
  pattern: null,
  shared: false,
  parent: null,
  children: [],
};
const nodes = new Map<string, RuralNode>([['/', root]]);
const fold = (s: string) => s.trim().toLowerCase().replaceAll('ё', 'е');
const patternText = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The old catalogue records four actual named streets. Accept ordinary address
// notation, but distinguish house 37 from 370, 37А, 37/1 and a separate building.
function addressPattern(street: string, number: string | null) {
  const name = patternText(fold(street).replace(/^улица\s+|\s+улица$/g, ''));
  const streetType = '(?:улица[[:space:]]+|ул[.][[:space:]]*|ул[[:space:]]+)';
  const segment =
    '(?:(?:^|[[:space:],;])' +
    streetType +
    name +
    '|(?:^|[,;][[:space:]]*)' +
    name +
    '[[:space:]]+(?:улица|ул[.]?))';
  if (!number)
    return (
      segment +
      '(?:$|[,;]|[[:space:]]+(?:$|[0-9]|д[.]?[[:space:]]*[0-9]|дом[[:space:]]+[0-9]))'
    );
  return (
    segment +
    '[[:space:]]*(?:[,;][[:space:]]*|[[:space:]]+)(?:(?:дом[[:space:]]+|д[.]?[[:space:]]*))?' +
    patternText(number) +
    '[[:space:]]*(?:$|[,;][[:space:]]*(?:кв(?:артира)?[.]?|офис)[[:space:]]*[0-9]+[[:space:]]*$)'
  );
}
for (const place of places) {
  const key = '/' + place.path;
  const parent = nodes.get(key.slice(0, key.lastIndexOf('/')) || '/');
  if (!parent || nodes.has(key))
    throw new Error('Invalid rural catalogue path ' + key);
  const node: RuralNode = {
    ...parent,
    key,
    name: place.name,
    kind: place.kind,
    parent,
    children: [],
    shared: place.shared === true,
  };
  const aliases = [
    ...new Set([place.name, ...(place.aliases ?? [])].map(fold)),
  ];
  if (place.kind === 'region') node.regionCode = place.region!;
  if (place.kind === 'area') node.areas = aliases;
  if (place.kind === 'city') node.cities = aliases;
  if (place.kind === 'street') node.street = place.name;
  if (place.kind === 'number') node.number = place.name;
  if (node.street) node.pattern = addressPattern(node.street, node.number);
  if (place.kind === 'kind') {
    const type = place.path.split('/').at(-1);
    if (type === 'dom' || type === 'chast_doma') {
      node.categories = ['house'];
      node.offer = type === 'dom' ? 'whole' : 'part';
    } else if (type === 'uchastok') node.categories = ['land'];
    else if (type === 'taunkhaus') node.categories = ['townhouse'];
    else throw new Error('Unmapped type ' + type);
  }
  parent.children.push(node);
  nodes.set(key, node);
}
const link = (n: RuralNode): RuralCatalogLink => ({
  key: n.key,
  name: n.kind === 'number' ? 'Дом ' + n.name : n.name,
});
for (const n of nodes.values())
  n.children.sort((a, b) =>
    a.name.localeCompare(b.name, 'ru', { numeric: true }),
  );
export const ruralNodes = [...nodes.values()];
export function ruralNode(key: string) {
  return nodes.get(key);
}
export function ruralPage(node: RuralNode): RuralCatalogPage {
  const chain: RuralNode[] = [];
  for (let n: RuralNode | null = node; n; n = n.parent) chain.unshift(n);
  const label = { whole: 'Дома', part: 'Части домов' }[node.offer ?? 'whole'];
  const focus =
    node.kind !== 'kind'
      ? root.name
      : node.offer
        ? label
        : node.categories[0] === 'land'
          ? 'Земельные участки'
          : 'Таунхаусы';
  const geo = chain
    .filter((n) => n.kind !== 'root' && n.kind !== 'kind')
    .map((n) => link(n).name);
  const title = geo.length
    ? focus + ' — ' + geo.join(', ')
    : 'Дома, дачи и участки в России';
  return {
    key: node.key,
    title,
    regionCode: node.regionCode,
    areaName: chain.find((n) => n.kind === 'area')?.name ?? null,
    cityName: chain.find((n) => n.kind === 'city')?.name ?? null,
    breadcrumbs: chain.map(link),
    children: node.children.map(link),
    shared: chain.some((n) => n.shared),
    category: node.categories.length === 1 ? node.categories[0]! : null,
  };
}
export const partTest =
  "EXISTS (SELECT 1 FROM listings offer WHERE offer.id=v.id AND offer.terms->>'houseOffer'='part')";
type Param = (v: unknown) => string;
export function ruralSql(node: RuralNode, param: Param, includeOffer = true) {
  const where = [
    "v.deal_type='sale'",
    'v.category=ANY(' + param(node.categories) + '::text[])',
  ];
  if (node.regionCode) where.push('v.region_code=' + param(node.regionCode));
  for (const [column, names] of [
    ['district', node.areas],
    ['locality', node.cities],
  ] as const)
    if (names.length)
      where.push(
        'translate(lower(btrim(v.' +
          column +
          ")),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе')=ANY(" +
          param(names) +
          '::text[])',
      );
  if (node.pattern)
    where.push(
      "translate(lower(v.address),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе') ~ " +
        param(node.pattern),
    );
  if (includeOffer && node.offer)
    where.push((node.offer === 'whole' ? 'NOT ' : '') + partTest);
  return where;
}
export function ruralIndexFilters(
  node: RuralNode,
  areas = node.areas,
  cities = node.cities,
): Record<string, unknown>[] {
  const clauses: Record<string, unknown>[] = [
    { term: { deal_type: 'sale' } },
    { terms: { category: node.categories } },
  ];
  if (node.regionCode) clauses.push({ term: { region_code: node.regionCode } });
  // The index stores unmodified keywords. Values from the live inventory also
  // cover mixed Russian casing and abbreviations already used by real sellers.
  if (node.areas.length) clauses.push({ terms: { district: areas } });
  if (node.cities.length) clauses.push({ terms: { locality: cities } });
  return clauses;
}
export function ruralIds(ids: string[]): Record<string, unknown> {
  if (!ids.length) return { match_none: {} };
  const should: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += 8192)
    should.push({ ids: { values: ids.slice(i, i + 8192) } });
  return should.length === 1
    ? should[0]!
    : { bool: { minimum_should_match: 1, should } };
}
