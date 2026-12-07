import { isIP } from 'node:net';
import { z } from 'zod';
import type { ListingExternalMedia } from '@raui/types/product';
import { publicIPv4 } from '../../common/outbound-policy';
import { preserveOnlineShowing } from './online-showing';

const keys = ['videoUrl', 'virtualTourUrl'] as const;

// These are visitor-initiated links. No URL is fetched or resolved by the API.
function isPublicHttpsLink(value: string) {
  if (!/^https:\/\//i.test(value) || /[\s\\]/u.test(value)) return false;
  if (
    [...value].some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    return false;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    if (isIP(host) === 4) return publicIPv4(host);
    if (host.startsWith('[')) {
      // Limit literal IPv6 destinations to global unicast addresses.
      return /^\[[23]/.test(host) && !/^\[2001:db8[:\]]/.test(host);
    }
    return (
      host.includes('.') &&
      !/(?:^|\.)(?:localhost|local|internal|home\.arpa)$/.test(host)
    );
  } catch {
    return false;
  }
}

export const publicHttpsUrl = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine(isPublicHttpsLink, {
    message: 'Укажите полную внешнюю HTTPS-ссылку без логина и пароля.',
  });
export const listingExternalMedia = z
  .object({
    videoUrl: publicHttpsUrl.optional(),
    virtualTourUrl: publicHttpsUrl.optional(),
  })
  .strict();

export const listingExternalMediaChanges = z
  .object({
    videoUrl: publicHttpsUrl.nullable().optional(),
    virtualTourUrl: publicHttpsUrl.nullable().optional(),
  })
  .strict();

// Read each key with the same allowlist as writes, including records imported
// before this contract. An invalid value cannot hide the other valid link.
export function readListingExternalMedia(
  stored: unknown,
): ListingExternalMedia {
  const media: ListingExternalMedia = {};
  if (!stored || typeof stored !== 'object' || Array.isArray(stored))
    return media;
  for (const key of keys) {
    const parsed = publicHttpsUrl.safeParse(
      (stored as Record<string, unknown>)[key],
    );
    if (parsed.success) media[key] = parsed.data;
  }
  return media;
}

type Terms = Record<string, unknown>;
export function listingTermsForWrite(
  current: Terms | undefined,
  replacement: Terms | undefined,
  changes: z.infer<typeof listingExternalMediaChanges> | undefined,
) {
  const terms = preserveOnlineShowing({ ...(replacement ?? current) }, current);
  delete terms.externalMedia;
  const media = readListingExternalMedia(current?.externalMedia);
  for (const key of keys) {
    const value = changes?.[key];
    if (value === null) delete media[key];
    else if (value !== undefined) media[key] = value;
  }
  if (Object.keys(media).length) terms.externalMedia = media;
  return terms;
}

export function listingWithExternalMedia<T extends { terms?: Terms }>(
  listing: T,
) {
  const { externalMedia, ...terms } = listing.terms ?? {};
  return {
    ...listing,
    terms,
    externalMedia: readListingExternalMedia(externalMedia),
  };
}
