import { api, ApiError } from './client';

export async function reportListingEvent(
  listingId: string,
  kind: 'view' | 'contact_reveal' | 'call_click',
  eventId: string,
) {
  const event = { schemaVersion: 1, listingId, kind, eventId };
  if (kind === 'call_click') {
    // Send before the dialer takes focus. These totals count activations, not users.
    await fetch('/api/v1/analytics/public-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      keepalive: true,
    }).catch(() => {});
    return;
  }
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
