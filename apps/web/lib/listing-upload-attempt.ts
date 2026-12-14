// Keep the attempt key until acceptance, including an interrupted response or tab reload.
const active = new Map<string, string>();

// Keep no local photos or filenames here. This tab may be discarded by the OS
// while the browser is in the background. The server remains authoritative.
export function listingBatchPending(listingId: string, pending?: boolean) {
  const key = 'raui-upload-incomplete:' + listingId;
  try {
    if (pending === true) sessionStorage.setItem(key, '1');
    if (pending === false) sessionStorage.removeItem(key);
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export async function listingUploadAttempt(
  listingId: string,
  kind: string,
  file: File,
  base64: string,
  fallback: string,
) {
  const fingerprint = crypto.subtle
    ? Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(base64),
          ),
        ),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('')
    : `${file.size}:${file.lastModified}`;
  const slot =
    'raui-media-attempt:' +
    JSON.stringify([listingId, kind, file.name, file.type, fingerprint]);
  let key = active.get(slot) ?? fallback;
  try {
    key = sessionStorage.getItem(slot) ?? key;
    sessionStorage.setItem(slot, key);
  } catch {
    /* In-memory retries still use the original key. */
  }
  active.set(slot, key);
  return {
    key,
    clear() {
      active.delete(slot);
      try {
        sessionStorage.removeItem(slot);
      } catch {
        /* Storage is optional. */
      }
    },
  };
}
