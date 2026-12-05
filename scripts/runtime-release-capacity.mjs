import { statfsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const GiB = 1024n ** 3n;
const minimumFreeInodes = 100_000n;
const filesystems = [
  { path: '/', name: 'System filesystem', minimumGiB: 12n },
  {
    path: '/var/lib/containerd',
    name: 'Container image filesystem',
    minimumGiB: 12n,
  },
  { path: '/srv/raui-db', name: 'Data filesystem', minimumGiB: 2n },
];

function observeFilesystem(path) {
  const directory = statSync(path, { bigint: true });
  const { bsize, bavail, ffree } = statfsSync(path, { bigint: true });
  if (!directory.isDirectory() || bsize <= 0n || bavail < 0n || ffree < 0n) {
    throw new Error('Invalid filesystem metrics');
  }
  return {
    device: directory.dev,
    freeBytes: bsize * bavail,
    freeInodes: ffree,
  };
}

export function assessRuntimeReleaseCapacity(observe = observeFilesystem) {
  const issues = [];
  const checked = [];
  const devices = new Set();
  let systemDevice;

  for (const { path, name, minimumGiB } of filesystems) {
    let metrics;
    try {
      metrics = observe(path);
    } catch {
      issues.push(`Cannot check filesystem at ${path}`);
      continue;
    }
    const { device, freeBytes, freeInodes } = metrics;
    if (path === '/') systemDevice = device;
    if (path === '/srv/raui-db' && device === systemDevice) {
      issues.push('Data directory is on the system filesystem');
    }

    if (devices.has(device)) continue;
    devices.add(device);
    const freeGiB = Number(freeBytes / (GiB / 1024n)) / 1024;
    checked.push(
      `${name}: ${freeGiB.toFixed(2)} GiB, ${freeInodes} free inodes`,
    );
    if (freeBytes < minimumGiB * GiB) {
      issues.push(`${name} requires at least ${minimumGiB} GiB free`);
    }
    if (freeInodes < minimumFreeInodes) {
      issues.push(`${name} requires at least ${minimumFreeInodes} free inodes`);
    }
  }
  return { issues, checked };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.platform !== 'linux' || process.argv.length !== 2) {
    console.error('Run without arguments on the Linux RAUI runtime host');
    process.exitCode = 1;
  } else {
    const { issues, checked } = assessRuntimeReleaseCapacity();
    checked.forEach((line) => console.log(line));
    issues.forEach((line) => console.error(line));
    if (issues.length) process.exitCode = 1;
  }
}
