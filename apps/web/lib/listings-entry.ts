export const groups = [
  { key: 'active', status: 'published', title: 'Активные' },
  { key: 'needsAction', status: 'needs_action', title: 'Ждут действий' },
  { key: 'drafts', status: 'draft', title: 'Черновики' },
  { key: 'removed', status: 'paused', title: 'Снятые' },
  { key: 'archived', status: 'archived', title: 'Архив' },
] as const;

export const cabinetStatusFilter = (status: unknown) =>
  groups.some((group) => group.status === status) ? 'status=' + status : '';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const isListingId = (id: string) => uuid.test(id);
export const isCorrectionSection = (section: string) =>
  ['photos', 'price', 'contacts', 'description', 'property'].includes(section);

// Same allowlist at entry and on return. Never accept a redirect URL.
export function inventoryHref(search: string, signingIn = false) {
  const input = new URLSearchParams(search);
  const once = (key: string) =>
    input.getAll(key).length === 1 ? input.get(key) || '' : '';
  const query = new URLSearchParams(signingIn ? 'action=listings' : '');
  const status = once('status'),
    tab = once('tab'),
    agency = once('agency'),
    listing = once('listing');
  if (cabinetStatusFilter(status)) query.set('status', status);
  if (tab === 'quality' || tab === 'feed') query.set('tab', tab);
  if (uuid.test(agency)) query.set('agency', agency);
  if (isListingId(listing)) {
    query.set('listing', listing);
    if (once('edit') === '1') query.set('edit', '1');
    const section = once('section');
    if (isCorrectionSection(section)) query.set('section', section);
  }
  return (
    (signingIn ? '/account' : '/account/listings') +
    (query.size ? '?' + query : '')
  );
}
