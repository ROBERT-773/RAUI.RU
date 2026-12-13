export const guestSessionProbeHeader = 'X-Raui-Session-Probe';

export function isBrowserSessionProbe(path: string, method: string) {
  if (method.toUpperCase() !== 'GET') return false;
  const endpoint = path.split('?', 1)[0];
  return (
    endpoint === 'v1/auth/me' ||
    endpoint === 'v1/auth/csrf' ||
    endpoint === 'v1/account/listing-marks'
  );
}
