import { ServiceUnavailableException } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool, PoolClient } from 'pg';

const transient = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  '08001',
  '08006',
  '53300',
  '57P03',
]);

function temporaryConnectionFailure(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    ('code' in error &&
      typeof error.code === 'string' &&
      transient.has(error.code)) ||
    error.message === 'Connection terminated due to connection timeout' ||
    error.message === 'timeout exceeded when trying to connect'
  );
}

type Callback = Parameters<Pool['connect']>[0];

export class ApplicationPool extends Pool {
  // Only HTTP boot requests a floor. Workers and standalone tests stay lazy.
  async warmUp() {
    this.options.min = 2;
    const results = await Promise.allSettled([this.connect(), this.connect()]);
    for (const result of results) {
      if (result.status === 'fulfilled') result.value.release();
    }
    return results.every((result) => result.status === 'fulfilled');
  }

  // Pool.query uses the callback form. Retry acquisition only, never the
  // callback, BEGIN, a statement or COMMIT. Preserve non-connection errors.
  override connect(): Promise<PoolClient>;
  override connect(callback: Callback): void;
  override connect(callback?: Callback) {
    const pending = this.acquire();
    if (!callback) return pending;
    void pending.then(
      (client) => callback(undefined, client, client.release),
      (error: Error) => callback(error, undefined, () => {}),
    );
  }

  private async acquire() {
    try {
      return await super.connect();
    } catch (error) {
      if (!temporaryConnectionFailure(error)) throw error;
    }
    await delay(50 + Math.floor(Math.random() * 50));
    try {
      return await super.connect();
    } catch (error) {
      if (!temporaryConnectionFailure(error)) throw error;
      throw new ServiceUnavailableException('Database temporarily unavailable');
    }
  }
}
