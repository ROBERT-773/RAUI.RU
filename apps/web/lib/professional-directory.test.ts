import { expect, test } from 'vitest';
import {
  directoryFilters,
  directoryLayout,
  directoryParams,
  pageNumber,
  professionalExperienceLabel,
} from './professional-directory';
import { professionalListingReturn } from './professional-listing-return';
import { agencyReturn, teamSource } from './professional-team';

const agentId = '11111111-1111-4111-8111-111111111111';
const agencyId = '22222222-2222-4222-8222-222222222222';
const listingId = '33333333-3333-4333-8333-333333333333';
const agencies = [{ id: agencyId, name: 'Тестовое агентство' }];
const regions = ['moscow', 'moscow_oblast'];

test.each([
  [0, 'В недвижимости меньше года'],
  [1, 'В недвижимости 1 год'],
  [2, 'В недвижимости 2 года'],
  [5, 'В недвижимости 5 лет'],
  [11, 'В недвижимости 11 лет'],
  [21, 'В недвижимости 21 год'],
  [22, 'В недвижимости 22 года'],
  [80, 'В недвижимости 80 лет'],
  [undefined, null],
  [null, null],
  [-1, null],
  [2.5, null],
  [81, null],
])(
  'uses the correct public label for %s years of experience',
  (years, label) => {
    expect(professionalExperienceLabel(years)).toBe(label);
  },
);

test('only an exact single tiles value selects the alternative layout', () => {
  expect(directoryLayout('tiles')).toBe('tiles');
  for (const value of [undefined, 'list', 'unknown', '', ' tiles', ['tiles']]) {
    expect(directoryLayout(value)).toBe('list');
  }
});

test('agency filters use a single profile UUID and only follow agent links', () => {
  const id = 'a6aebecd-076e-4e31-b28c-6ae19d3d4994';
  const filters = directoryFilters({ agency: id.toUpperCase() });
  expect(filters).toEqual({ agency: id });
  for (const agency of [
    undefined,
    'name',
    [id],
    id + ' ',
    id.slice(1),
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  ]) {
    expect(directoryFilters({ agency })).toEqual({});
  }
  expect(
    new URLSearchParams(directoryParams('moscow', 'agency', filters)).has(
      'agency',
    ),
  ).toBe(false);
});

test('the default layout is omitted while tiles retains all regions, filters and page', () => {
  const filters = directoryFilters({
    q: 'Пётр',
    service: 'rent',
    district: 'Тверской',
  });
  const params = new URLSearchParams(
    directoryParams(undefined, 'agent', filters, 3, 'tiles'),
  );
  expect(Object.fromEntries(params)).toEqual({
    kind: 'agent',
    q: 'Пётр',
    service: 'rent',
    district: 'Тверской',
    region: 'all',
    page: '3',
    layout: 'tiles',
  });
  expect(directoryParams('moscow', 'agent', filters)).toBe(
    directoryParams('moscow', 'agent', filters, 1, 'list'),
  );
  expect(
    new URLSearchParams(directoryParams('moscow', 'agent', filters)).has(
      'layout',
    ),
  ).toBe(false);
});

test('return from a listing retains the catalog layout separately from profile filters', () => {
  const from = directoryParams(undefined, 'agent', { q: 'Пётр' }, 3, 'tiles');
  const source = new URLSearchParams({
    profile: agentId,
    region: 'moscow',
    deal: 'rent',
    page: '2',
    from,
  });
  const result = professionalListingReturn(source.toString(), listingId, [
    { id: agentId },
  ]);
  expect(result).toEqual({
    pathname: '/professionals/' + agentId,
    query: { region: 'moscow', deal: 'rent', page: '2', from },
    hash: 'professional-listing-' + listingId,
  });
  const previous = Object.fromEntries(new URLSearchParams(result?.query.from));
  expect(directoryLayout(previous.layout)).toBe('tiles');
  expect(previous.region).toBe('all');
  expect(pageNumber(previous.page)).toBe(3);
});

test('return through an agency team keeps its own filters and the catalog layout', () => {
  const from = directoryParams(
    undefined,
    'agency',
    { service: 'sell' },
    4,
    'tiles',
  );
  const source = teamSource(
    agencyId,
    new URLSearchParams({
      region: 'moscow_oblast',
      deal: 'sale',
      page: '2',
      teamQ: 'Пётр',
      teamPage: '3',
      from,
    }),
  );
  const origin = agencyReturn(source, agentId, agencies, regions);
  expect(origin?.agency).toEqual(agencies[0]);
  const listingSource = new URLSearchParams({
    profile: agentId,
    deal: 'rent',
    teamFrom: origin?.source ?? '',
  });
  const listingReturn = professionalListingReturn(
    listingSource.toString(),
    listingId,
    [{ id: agentId }],
  );
  expect(listingReturn?.query.deal).toBe('rent');
  const returnedAgency = agencyReturn(
    listingReturn?.query.teamFrom,
    agentId,
    agencies,
    regions,
  );
  expect(returnedAgency).toEqual(origin);
  const href = new URL(returnedAgency?.href ?? '', 'http://example.test');
  expect(href.pathname).toBe('/professionals/' + agencyId);
  expect(href.hash).toBe('#agency-team-member-' + agentId);
  expect(Object.fromEntries(href.searchParams)).toEqual({
    region: 'moscow_oblast',
    deal: 'sale',
    page: '2',
    teamQ: 'Пётр',
    teamPage: '3',
    from,
  });
  expect(
    Object.fromEntries(
      new URLSearchParams(href.searchParams.get('from') ?? ''),
    ),
  ).toEqual({
    kind: 'agency',
    region: 'all',
    service: 'sell',
    page: '4',
    layout: 'tiles',
  });
});

test('agency return omits an explicit list layout and still requires a public affiliation', () => {
  const nested = new URLSearchParams({
    kind: 'agency',
    region: 'all',
    layout: 'list',
  });
  const source = teamSource(
    agencyId,
    new URLSearchParams({ from: nested.toString() }),
  );
  const origin = agencyReturn(source, agentId, agencies, regions);
  expect(new URLSearchParams(origin?.source).get('from')).toBe(
    'kind=agency&region=all',
  );
  expect(agencyReturn(source, agentId, [], regions)).toBeNull();
});
