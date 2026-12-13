// Keep the attempt key until acceptance, including an interrupted response or tab reload.
const active = new Map<string, string>();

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
