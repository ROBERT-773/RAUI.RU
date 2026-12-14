// Run on loopback with isolated, temporary credentials. --dev needs no release build.
import { spawn } from 'node:child_process';
import { mkdir, open, stat, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const cwd = fileURLToPath(new URL('../', import.meta.url));
const port = '4270';
const origin = 'http://127.0.0.1:' + port;
const key = randomBytes(32).toString('hex');
// This identifier is public. Do not send the owner credential to probe the port.
const instance = randomBytes(16).toString('hex');
const folder = join(cwd, '.cache');
await mkdir(folder, { recursive: true });
const launcher = join(folder, 'admin-owner.html');
const child = spawn(
  process.execPath,
  [
    'node_modules/next/dist/bin/next',
    ...(process.argv.includes('--dev') ? ['dev', '--webpack'] : ['start']),
    '--hostname',
    '127.0.0.1',
    '--port',
    port,
  ],
  {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      DEPLOYMENT_ENV: 'local',
      SITE_URL: origin,
      WEB_ORIGIN: origin,
      API_INTERNAL_URL: 'http://127.0.0.1:1',
      RAUI_ADMIN_DEMO_KEY: key,
      RAUI_ADMIN_DEMO_ORIGIN: origin,
      RAUI_ADMIN_DEMO_INSTANCE: instance,
    },
  },
);
const finished = new Promise((resolve) =>
  child.once('close', (code) => resolve(code)),
);
child.once('error', () =>
  console.error('Не удалось запустить локальный стенд.'),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => child.kill());
let created;
try {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode || child.killed) break;
    const ready = await fetch(origin + '/api/admin-preview', {
      signal: AbortSignal.timeout(2000),
      redirect: 'error',
    }).catch(() => null);
    await ready?.body?.cancel();
    if (
      ready?.status === 401 &&
      ready.headers.get('X-RAUI-Preview-Instance') === instance &&
      child.exitCode === null &&
      !child.killed
    ) {
      // Never replace another instance's launcher or follow an existing symlink.
      const file = await open(launcher, 'wx', 0o600);
      try {
        created = await file.stat({ bigint: true });
        await file.writeFile(
          '<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Вход на локальный стенд РАУИ</title><a href="' +
            origin +
            '/admin/preview#owner=' +
            key +
            '">Войти в кабинет владельца РАУИ на этом компьютере</a>',
        );
      } finally {
        await file.close();
      }
      console.log(
        'Локальный вход владельца доступен в apps/web/.cache/admin-owner.html',
      );
      break;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  if (!created)
    throw new Error(
      'Стенд не запущен. Проверьте доступность порта 4270 и локальную сборку.',
    );
  process.exitCode = (await finished) ?? 0;
} catch (error) {
  if (child.exitCode === null && !child.signalCode) child.kill();
  await finished;
  console.error(
    error.code === 'EEXIST'
      ? 'Файл входа уже существует. Текущий запуск остановлен без замены ссылки.'
      : error.message,
  );
  process.exitCode = 1;
} finally {
  if (created) {
    const current = await stat(launcher, { bigint: true }).catch(() => null);
    if (current?.dev === created.dev && current.ino === created.ino)
      await unlink(launcher);
  }
}
