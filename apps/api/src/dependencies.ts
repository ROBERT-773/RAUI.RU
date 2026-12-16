import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { readdir } from 'node:fs/promises';
import { createClient } from 'redis';
import { loadConfig } from './config';
import { Database } from './modules/database/database';

let requiredMigrations: string[] | undefined;

export async function checkPostgres(db: Database) {
  // Resolve the same directory and file pattern as the release migration runner.
  // Newer additive migrations must not prevent rolling back the application.
  requiredMigrations ??= (await readdir('migrations')).filter((name) =>
    /^\d+_.+\.sql$/.test(name),
  );
  const [state] = await db.rows<{ version: string; applied: string[] | null }>(
    'SELECT PostGIS_Version() AS version, array_agg(name) AS applied FROM public.schema_migrations',
  );
  const applied = new Set(state?.applied);
  if (
    !state?.version ||
    !requiredMigrations.length ||
    !requiredMigrations.every((name) => applied.has(name))
  )
    throw new Error('Database not ready');
}

// During boot an empty cluster can accept connections before the schema exists.
// Share the initial schema probe across requests. Readiness stays uncached.
export function initialSchemaReady(check: () => Promise<void>) {
  let pending: Promise<boolean> | undefined;
  return () => {
    pending ??= check().then(
      () => true,
      () => {
        pending = undefined;
        return false;
      },
    );
    return pending;
  };
}

@Injectable()
export class Dependencies implements OnModuleDestroy {
  private readonly config = loadConfig();
  private readonly redis = createClient({
    url: this.config.REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
  });
  private connecting: Promise<unknown> | undefined;
  constructor(private readonly db: Database) {
    this.redis.on('error', () => {});
  }
  async check() {
    await checkPostgres(this.db);
    if (!this.redis.isOpen) {
      this.connecting ??= this.redis.connect().finally(() => {
        this.connecting = undefined;
      });
      await this.connecting;
    }
    if (
      (await this.redis.withAbortSignal(AbortSignal.timeout(2000)).ping()) !==
      'PONG'
    )
      throw new Error('Redis unavailable');
  }
  async onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }
}
