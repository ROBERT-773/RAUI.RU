import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const productionMessage =
  'Workstation and CI Docker commands are blocked on the RAUI production host.';

export function assertNonProductionDocker(env = process.env) {
  if (existsSync('/opt/raui-public/compose-app.json')) {
    throw new Error(productionMessage);
  }

  function readDocker(args) {
    try {
      return execFileSync('docker', args, {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 10000,
      }).trim();
    } catch {
      throw new Error(
        'Could not verify the Docker target. Start local Docker and retry.',
      );
    }
  }

  const endpoint =
    (!env.DOCKER_CONTEXT && env.DOCKER_HOST) ||
    readDocker([
      'context',
      'inspect',
      '--format',
      '{{.Endpoints.docker.Host}}',
    ]);
  if (
    /[\r\n]/.test(endpoint) ||
    !(
      endpoint.startsWith('unix:///') ||
      endpoint.startsWith('npipe:////./pipe/')
    )
  ) {
    throw new Error(
      'RAUI build and test commands require a local Docker socket.',
    );
  }

  const names = readDocker([
    'container',
    'ls',
    '--all',
    '--format',
    '{{.Names}}',
  ]);
  if (names.split(/\r?\n/).some((name) => name.startsWith('raui-public-'))) {
    throw new Error(productionMessage);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    assertNonProductionDocker();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 64;
  }
}
