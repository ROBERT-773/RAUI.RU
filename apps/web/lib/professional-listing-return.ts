import { pageNumber, professionalDeal } from './professional-directory';
import { teamSearch } from './professional-team';

export const profileListingAnchorPrefix = 'professional-listing-';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function professionalListingReturn(
  input: unknown,
  listingId: string,
  profiles: readonly { id: string }[],
) {
  if (typeof input !== 'string' || input.length > 8192 || !uuid.test(listingId))
    return null;
  const requested = new URLSearchParams(input);
  const id = requested.get('profile');
  if (!id || !uuid.test(id) || !profiles.some((profile) => profile.id === id))
    return null;

  const query = new URLSearchParams();
  const region = requested.get('region');
  if (region && /^[a-z\d_]{1,60}$/i.test(region)) query.set('region', region);
  const deal = professionalDeal(requested.get('deal') ?? undefined);
  if (deal) query.set('deal', deal);
  for (const key of ['page', 'reviewsPage', 'teamPage']) {
    const number = pageNumber(requested.get(key) ?? undefined);
    if (number > 1) query.set(key, String(number));
  }
  const name = teamSearch(requested.get('teamQ') ?? undefined);
  if (name) query.set('teamQ', name);
  for (const key of ['from', 'teamFrom']) {
    const value = requested.get(key);
    if (value && value.length <= 4096) query.set(key, value);
  }

  return {
    pathname: '/professionals/' + id,
    query: Object.fromEntries(query),
    hash: profileListingAnchorPrefix + listingId,
  };
}
