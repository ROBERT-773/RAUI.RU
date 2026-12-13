export type RecoveryChannel = 'phone' | 'email';

export type RecoveryChallenge = {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
};

type PendingRecovery = {
  channel: RecoveryChannel;
  destination: string;
  browserKey: string;
  challenge: RecoveryChallenge;
};

const storageKey = 'raui.pendingPasswordRecovery';

export function readPendingPasswordRecovery(): PendingRecovery | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const pending = JSON.parse(raw) as Partial<PendingRecovery> | null;
    if (
      pending &&
      typeof pending.destination === 'string' &&
      (pending.channel === 'phone'
        ? /^\+7\d{10}$/.test(pending.destination)
        : pending.channel === 'email' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pending.destination) &&
          pending.destination.length <= 254) &&
      typeof pending.browserKey === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(pending.browserKey) &&
      typeof pending.challenge?.challengeId === 'string' &&
      /^[\da-f-]{36}$/i.test(pending.challenge.challengeId) &&
      Date.parse(pending.challenge.expiresAt) > Date.now() &&
      Number.isFinite(Date.parse(pending.challenge.resendAfter))
    ) {
      return pending as PendingRecovery;
    }
  } catch {
    // Storage can be unavailable or contain an obsolete receipt.
  }
  writePendingPasswordRecovery(null);
  return null;
}

export function writePendingPasswordRecovery(pending: PendingRecovery | null) {
  try {
    if (pending) {
      // Copy only the receipt and its binding fields, never request credentials.
      const { channel, destination, browserKey, challenge } = pending;
      const { challengeId, expiresAt, resendAfter } = challenge;
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          channel,
          destination,
          browserKey,
          challenge: { challengeId, expiresAt, resendAfter },
        }),
      );
    } else {
      window.sessionStorage.removeItem(storageKey);
    }
  } catch {
    // The active form still works without browser storage.
  }
}
