export function retryAfterMs(value: string | null, now = Date.now()) {
  if (!value) return undefined;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Number.isSafeInteger(delay) ? Math.max(0, delay) : undefined;
}
