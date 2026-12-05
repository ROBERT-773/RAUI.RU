import assert from 'node:assert/strict';
import test from 'node:test';
import { assessRuntimeReleaseCapacity } from './runtime-release-capacity.mjs';

const GiB = 1024n ** 3n;
const host = {
  '/': { device: 1n, freeBytes: 12n * GiB, freeInodes: 100_000n },
  '/var/lib/containerd': {
    device: 1n,
    freeBytes: 12n * GiB,
    freeInodes: 100_000n,
  },
  '/srv/raui-db': { device: 2n, freeBytes: 2n * GiB, freeInodes: 100_000n },
};

function assess(overrides = {}) {
  return assessRuntimeReleaseCapacity((path) => overrides[path] ?? host[path]);
}

test('allows a release at the minimum with a separate data filesystem', () => {
  assert.deepEqual(assess().issues, []);
});

test('blocks a release when the system disk is low even with ample space on the data disk', () => {
  assert.match(
    assess({ '/': { ...host['/'], freeBytes: 9n * GiB } }).issues.join('\n'),
    /System filesystem.*12 GiB/,
  );
});

test('checks Docker space after its image store moves off the system disk', () => {
  assert.match(
    assess({
      '/var/lib/containerd': {
        ...host['/var/lib/containerd'],
        device: 3n,
        freeBytes: 11n * GiB,
      },
    }).issues.join('\n'),
    /Container image filesystem.*12 GiB/,
  );
});

test('blocks a release if its data filesystem is absent or out of file entries', () => {
  assert.match(
    assess({
      '/srv/raui-db': { ...host['/srv/raui-db'], device: host['/'].device },
    }).issues.join('\n'),
    /Data directory.*system filesystem/,
  );
  assert.match(
    assess({
      '/srv/raui-db': { ...host['/srv/raui-db'], freeInodes: 99_999n },
    }).issues.join('\n'),
    /Data filesystem.*100000 free inodes/,
  );
});

test('fails closed if storage metrics cannot be read', () => {
  assert.match(
    assessRuntimeReleaseCapacity((path) => {
      if (path === '/var/lib/containerd') throw new Error('inaccessible mount');
      return host[path];
    }).issues.join('\n'),
    /Cannot check .*\/var\/lib\/containerd/,
  );
});
