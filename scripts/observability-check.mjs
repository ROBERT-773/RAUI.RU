import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Both registries serve the same pinned Prometheus v3.5.0 manifest.
const pinnedImage =
  'prom/prometheus@sha256:63805ebb8d2b3920190daf1cb14a60871b16fd38bed42b857a3182bc621f4996';
const registries = [`mirror.gcr.io/${pinnedImage}`, pinnedImage];
const image =
  registries.find(
    (reference) =>
      spawnSync('docker', ['image', 'inspect', reference], {
        stdio: 'ignore',
        timeout: 5000,
      }).status === 0,
  ) ??
  registries.find(
    (reference) =>
      spawnSync('docker', ['pull', reference], {
        stdio: 'inherit',
        timeout: 90000,
      }).status === 0,
  );
if (!image) throw new Error('Could not load the pinned Prometheus image');

const directory = fileURLToPath(
  new URL('../infra/observability', import.meta.url),
);
for (const args of [
  ['check', 'rules', 'alerts.yml'],
  ['test', 'rules', 'alerts.test.yml'],
]) {
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '--pull',
      'never',
      '--user',
      `${process.getuid()}:${process.getgid()}`,
      '--network',
      'none',
      '--read-only',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=128m',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--memory',
      '256m',
      '--cpus',
      '1',
      '--mount',
      `type=bind,source=${directory},target=/rules,readonly`,
      '--workdir',
      '/rules',
      '--entrypoint',
      '/bin/promtool',
      image,
      ...args,
    ],
    { stdio: 'inherit', timeout: 120000 },
  );
}
