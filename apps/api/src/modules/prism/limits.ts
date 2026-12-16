import { createHmac, randomBytes } from 'node:crypto';

const rates = {
  '/v1/prism/config': 120,
  '/v1/prism/events': 90,
  '/v1/prism/feedback': 30,
} as const;
export type PrismRoute = keyof typeof rates;
export function isPrismRoute(path: unknown): path is PrismRoute {
  return typeof path === 'string' && Object.hasOwn(rates, path);
}

// Only a process-local, short-lived HMAC is used for abuse protection.
// No public assistant request should leave an IP entry in rate_limits.
export class PrismLimits {
  private key = randomBytes(32);
  private until = 0;
  private readonly counts = new Map<string, number>();
  consume(path: PrismRoute, client: string) {
    const now = Date.now();
    if (now >= this.until) {
      this.counts.clear();
      this.until = now + 60_000;
      this.key = randomBytes(32);
    }
    const key = createHmac('sha256', this.key)
      .update(path)
      .update('\0')
      .update(client)
      .digest('hex');
    const used = this.counts.get(key) ?? 0;
    if (used >= rates[path] || (used === 0 && this.counts.size >= 20_000))
      return Math.ceil((this.until - now) / 1000);
    this.counts.set(key, used + 1);
    return 0;
  }
}
