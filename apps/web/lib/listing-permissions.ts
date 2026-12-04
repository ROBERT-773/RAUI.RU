export function mayPublishListing(role: string) {
  return ['owner', 'agent', 'agency', 'developer', 'admin'].includes(role);
}

export function mayPublishForAgency(role?: string) {
  return role === 'agent' || role === 'agency';
}

export function hasListingContacts(profile: {
  email_verified_at?: string | null;
  phone_verified_at?: string | null;
  listing_contact_ready?: boolean;
}) {
  return Boolean(
    profile.email_verified_at &&
    (profile.listing_contact_ready ?? profile.phone_verified_at),
  );
}
