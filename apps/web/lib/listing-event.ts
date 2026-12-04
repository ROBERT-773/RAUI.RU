import { api, ApiError } from './client';

export async function reportListingEvent(
  listingId: string,
  kind: 'view' | 'contact_reveal',
  eventId: string,
) {
  const event = { schemaVersion: 1, listingId, kind, eventId };
  try {
    await api('v1/analytics/events', 'POST', event, { requireSession: true });
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    )
      await api('v1/analytics/public-events', 'POST', event).catch(() => {});
  }
}
