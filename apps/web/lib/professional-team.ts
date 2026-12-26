import {
  directoryFilters,
  directoryEntry,
  directoryLayout,
  directoryParams,
  directorySource,
  pageNumber,
  professionalDeal,
  type PageQuery,
} from './professional-directory';

export type PublicAgency = { id: string; name: string };
export type PublicTeamMember = {
  id: string;
  name: string;
  kind: 'agent';
  imageId: string | null;
  rating: number | null;
  reviewCount: number;
  writtenReviewCount?: number;
};
export type PublicTeam = {
  items: PublicTeamMember[];
  total: number;
  matched: number;
  page: number;
  hasMore: boolean;
};

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const teamMemberAnchorPrefix = 'agency-team-member-';

export function teamSearch(value: PageQuery[string]) {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

export function teamMemberAnchor(id: string) {
  return teamMemberAnchorPrefix + id;
}

export function teamSource(agencyId: string, query: URLSearchParams) {
  const source = new URLSearchParams(query);
  source.set('agency', agencyId);
  return source.toString();
}

export function agencyReturn(
  input: PageQuery[string],
  memberId: string,
  agencies: readonly PublicAgency[],
  regions: readonly string[],
) {
  if (typeof input !== 'string' || input.length > 4096 || !uuid.test(memberId))
    return null;
  const requested = new URLSearchParams(input);
  const id = requested.get('agency');
  if (!id || !uuid.test(id)) return null;
  const agency = agencies.find((item) => item.id === id);
  if (!agency) return null;
  const safe = new URLSearchParams();
  const region = requested.get('region');
  if (region && regions.includes(region)) safe.set('region', region);
  const deal = professionalDeal(requested.get('deal') ?? undefined);
  if (deal) safe.set('deal', deal);
  const term = teamSearch(requested.get('teamQ') ?? undefined);
  if (term) safe.set('teamQ', term);
  for (const name of ['page', 'reviewsPage', 'teamPage']) {
    const number = pageNumber(requested.get(name) ?? undefined);
    if (number > 1) safe.set(name, String(number));
  }
  const parent = requested.get('from');
  if (parent) {
    const directory = Object.fromEntries(new URLSearchParams(parent));
    const parentRegion = regions.find((code) => code === directory.region);
    safe.set(
      'from',
      directorySource(
        directoryParams(
          parentRegion,
          'agency',
          directoryFilters(directory),
          pageNumber(directory.page),
          directoryLayout(directory.layout),
        ),
        directoryEntry(directory.entry),
      ),
    );
  }
  return {
    agency,
    source: teamSource(agency.id, safe),
    href:
      '/professionals/' +
      encodeURIComponent(agency.id) +
      (safe.size ? '?' + safe : '') +
      '#' +
      teamMemberAnchor(memberId),
  };
}
