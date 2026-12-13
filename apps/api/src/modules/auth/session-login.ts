import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Request } from 'express';
import { isIP } from 'node:net';
import { trustedSessionIp } from '../../common/security';
import { Database } from '../database/database';

// These are hints for the account owner, never authentication factors. No raw
// header, model, browser version or client-provided label goes into storage.
function deviceLabel(ua: string) {
  const platform = [
    [/iPhone|iPod/i, 'Телефон iPhone'],
    [/iPad|Macintosh.*Mobile\//i, 'Планшет iPad'],
    [/Android.*Mobile/i, 'Телефон Android'],
    [/Android/i, 'Устройство Android'],
    [/Windows NT/i, 'Компьютер Windows'],
    [/Macintosh/i, 'Компьютер Mac'],
    [/CrOS/i, 'Компьютер Chromebook'],
    [/Linux/i, 'Компьютер Linux'],
  ] as const;
  const browsers = [
    [/YaBrowser\//i, 'Яндекс Браузер'],
    [/Edg(?:e|A|iOS)?\//i, 'Edge'],
    [/OPR\//i, 'Opera'],
    [/SamsungBrowser\//i, 'Samsung Internet'],
    [/(?:Firefox|FxiOS)\//i, 'Firefox'],
    [/(?:Chrome|CriOS)\//i, 'Chrome'],
    [/Version\/.*Safari\//i, 'Safari'],
  ] as const;
  const device = platform.find(([pattern]) => pattern.test(ua))?.[1];
  const browser = browsers.find(([pattern]) => pattern.test(ua))?.[1];
  if (!device) return browser ? 'Браузер ' + browser : null;
  return browser ? device + ' · ' + browser : device;
}

export function sessionLoginDetails(req: Request | undefined) {
  const ip = trustedSessionIp(req);
  return {
    ip: ip && isIP(ip) ? ip : null,
    device: deviceLabel((req?.headers?.['user-agent'] ?? '').slice(0, 512)),
  };
}

@Injectable()
export class SessionLoginCleanup implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private stopping = false;

  constructor(private readonly db: Database) {}

  onModuleInit() {
    this.schedule(0);
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.pending;
  }

  private schedule(ms: number) {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.pending = this.clearExpired().then(
        (count) => this.schedule(count === 500 ? 100 : 60_000),
        () => {
          Logger.warn(
            'auth.session_details.cleanup_failed',
            SessionLoginCleanup.name,
          );
          this.schedule(60_000);
        },
      );
    }, ms);
    this.timer.unref();
  }

  async clearExpired() {
    const result = await this.db.pool.query(
      `UPDATE sessions SET login_device=NULL, login_ip=NULL
       WHERE id IN (SELECT id FROM sessions
         WHERE (login_ip IS NOT NULL OR login_device IS NOT NULL)
           AND expires_at <= statement_timestamp()
         ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED)`,
    );
    return result.rowCount;
  }
}
