import type { SmsDeliveryReceipt } from './sms-delivery';

export function signInBrowserKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export interface SmsChallenge extends Partial<SmsDeliveryReceipt> {
  challengeId: string;
  resendAfter: string;
  expiresAt: string;
  deliveryStatus?: boolean;
}

export interface PendingSignInSms {
  phone: string;
  browserKey: string;
  requestKey: string;
  until: number;
  challenge?: SmsChallenge;
}

const storageKey = 'raui.pendingSignInSms';

export function readPendingSignInSms(): PendingSignInSms | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (
      item &&
      Number.isFinite(item.until) &&
      item.until > Date.now() &&
      typeof item.phone === 'string' &&
      /^\+[1-9]\d{7,14}$/.test(item.phone) &&
      typeof item.browserKey === 'string' &&
      /^[\w-]{43}$/.test(item.browserKey) &&
      typeof item.requestKey === 'string' &&
      item.requestKey.length === 36 &&
      (!item.challenge ||
        (typeof item.challenge.challengeId === 'string' &&
          Date.parse(item.challenge.expiresAt) > Date.now() &&
          Number.isFinite(Date.parse(item.challenge.resendAfter))))
    )
      return item;
    window.sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage may be unavailable in a restricted browsing context. */
  }
  return null;
}

export function writePendingSignInSms(item: PendingSignInSms | null) {
  try {
    if (item) window.sessionStorage.setItem(storageKey, JSON.stringify(item));
    else window.sessionStorage.removeItem(storageKey);
  } catch {
    /* The active form also keeps its challenge in memory. */
  }
}
