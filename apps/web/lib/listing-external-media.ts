import type { ListingExternalMedia } from '@raui/types/product';
export type { ListingExternalMedia } from '@raui/types/product';

export const listingMediaFields = [
  { key: 'videoUrl', label: 'Ссылка на видео', action: 'Смотреть видео' },
  {
    key: 'virtualTourUrl',
    label: 'Ссылка на 3D-тур',
    action: 'Открыть 3D-тур',
  },
] as const;

function publicMediaHost(hostname: string) {
  const host = hostname.replace(/\.$/, '');
  if (host.startsWith('['))
    return /^\[[23][a-f0-9]{3}:/.test(host) && !host.startsWith('[2001:db8:');
  if (
    !host.includes('.') ||
    /(?:^|\.)(?:local|localhost|internal|home\.arpa)$/.test(host)
  )
    return false;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
  const [a, b, c] = host.split('.').map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a! >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 &&
      (b === 168 || b === 0 || b === 2 || (b === 88 && c === 99))) ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0)
  );
}

export function mediaHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const text = value.trim();
  if (
    text.length > 2000 ||
    !/^https:\/\//i.test(text) ||
    /[\s\\]/u.test(text) ||
    [...text].some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    return;
  try {
    const url = new URL(text);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      publicMediaHost(url.hostname)
    )
      return text;
  } catch {
    return;
  }
}

export function externalMediaError(media: ListingExternalMedia) {
  for (const { key, label } of listingMediaFields) {
    const raw = media[key]?.trim();
    if (raw && !mediaHref(raw))
      return (
        label + ' должна вести на публичную HTTPS-страницу без логина и пароля.'
      );
  }
}

export function mediaChanges(
  current: ListingExternalMedia,
  saved: ListingExternalMedia = {},
) {
  const changes: Partial<Record<keyof ListingExternalMedia, string | null>> =
    {};
  for (const { key } of listingMediaFields) {
    const next = current[key]?.trim() || null;
    if (next !== (saved[key]?.trim() || null)) changes[key] = next;
  }
  return changes;
}
