import { test, expect } from 'vitest';
import { inventoryHref } from './listings-entry';

test('preserves accepted inventory parameters across sign-in', () => {
  const listing = '01234567-1234-1234-1234-0123456789ab';
  const agency = '12345678-1234-1234-1234-0123456789ab';
  for (const status of [
    'draft',
    'published',
    'needs_action',
    'paused',
    'archived',
  ]) {
    const query =
      'status=' +
      status +
      '&tab=quality&agency=' +
      agency +
      '&listing=' +
      listing +
      '&edit=1&section=photos';
    const entry = inventoryHref('?' + query, true);
    expect(entry).toBe('/account?action=listings&' + query);
    expect(inventoryHref(new URL(entry, 'https://example.test').search)).toBe(
      '/account/listings?' + query,
    );
  }
  expect(inventoryHref('?tab=feed')).toBe('/account/listings?tab=feed');
});
test('drops unknown, ambiguous and unrelated parameters on both sides', () => {
  for (const search of [
    '?next=https://example.test&returnTo=//example.test&action=publish&draft=3',
    '?status=other&tab=wrong&agency=not-an-id',
    '?status=draft&status=paused&tab=quality&tab=feed',
    '?listing=34&edit=1&section=photos',
    '?section=price&edit=1',
  ]) {
    expect(inventoryHref(search)).toBe('/account/listings');
    expect(inventoryHref(search, true)).toBe('/account?action=listings');
  }
});
