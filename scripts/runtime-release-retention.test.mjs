import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const now = Date.parse('2026-12-04T00:00:00Z');
const imageId = (digit) => `sha256:${digit.repeat(64)}`;
const releaseName = (digit) => `portal-work-${digit.repeat(12)}`;
const tag = (digit, role = 'web') =>
  `raui-runtime:${releaseName(digit)}-${role}`;
const pinnedDigest = `raui-runtime@${imageId('f')}`;

function image(digit, day, tags = [tag(digit)]) {
  return {
    id: imageId(digit),
    created: `2026-10-${day}T00:00:00Z`,
    tags,
  };
}

test('reports only old unreferenced release tags for review', async () => {
  const { planRuntimeImageRetention } =
    await import('./runtime-release-retention.mjs');
  const plan = planRuntimeImageRetention({
    now,
    images: [
      image('1', '01'),
      image('2', '02'),
      image('3', '03'),
      image('4', '04'),
      image('5', '05'),
      image('6', '06', [tag('6'), 'raui-runtime:preserved-alias']),
      image('7', '07'),
      { ...image('8', '08'), digests: [pinnedDigest] },
      image('a', '10', [tag('a', 'api')]),
      image('b', '11', ['raui-runtime:local']),
      { ...image('c', '12'), created: '2026-11-25T00:00:00Z' },
      image('d', '12', [tag('d', 'api')]),
      image('e', '02', [tag('2', 'api')]),
    ],
    containerImageIds: [imageId('2')],
    protectedReferences: [tag('3'), pinnedDigest],
    protectedImageIds: [imageId('4')],
    protectedReleases: [releaseName('5')],
  });
  assert.deepEqual(
    plan.review.map(({ reference }) => reference),
    [tag('1'), tag('7')],
  );
  assert.ok(
    plan.retained.some(({ reference }) => reference === tag('2', 'api')),
  );
  assert.ok(plan.retained.some(({ reference }) => reference === tag('c')));
  assert.ok(
    !plan.retained.some(({ reference }) => reference === 'raui-runtime:local'),
  );
});

test('reads mixed web/API release receipts and protects rollback and migration evidence', async () => {
  const { readRuntimeReleaseState } =
    await import('./runtime-release-retention.mjs');
  const root = mkdtempSync(join(tmpdir(), 'raui-retention-'));
  const write = (pathname, value) =>
    writeFileSync(join(root, pathname), JSON.stringify(value));
  const webPath = `releases/${releaseName('1')}`;
  const apiPath = `releases/${releaseName('2')}`;
  const migrationPath = `releases/${releaseName('4')}`;
  try {
    for (const pathname of [webPath, apiPath, migrationPath]) {
      mkdirSync(join(root, pathname), { recursive: true });
    }
    write('compose-web.json', { services: { web: { image: tag('1') } } });
    write('compose-app.json', {
      services: {
        api: { image: tag('2', 'api') },
        worker: { image: tag('8', 'api') },
      },
    });
    write(`${webPath}/published.json`, {
      revision: '1'.repeat(64),
      base: '3'.repeat(64),
      web: tag('1'),
      webId: imageId('1'),
      api: tag('2', 'api'),
      apiId: imageId('2'),
      namespaceVerified: true,
    });
    write(`${apiPath}/published.json`, {
      revision: '2'.repeat(64),
      webId: imageId('a'),
      apiId: imageId('2'),
      namespaceVerified: true,
    });
    write(`${webPath}/compose-web.previous.json`, {
      services: { web: { image: tag('3') } },
    });
    write(`${apiPath}/compose-app.previous.json`, {
      services: { api: { image: tag('9', 'api') } },
    });
    write(`${migrationPath}/migration-verified.json`, {
      apiId: imageId('4'),
      oldCount: 81,
      newCount: 82,
    });

    const state = readRuntimeReleaseState(root);
    assert.deepEqual(state.active, {
      web: { reference: tag('1'), id: imageId('1') },
      api: { reference: tag('2', 'api'), id: imageId('2') },
    });
    assert.ok(state.protectedReferences.includes(tag('8', 'api')));
    assert.ok(state.protectedReferences.includes(tag('9', 'api')));
    assert.ok(state.protectedImageIds.includes(imageId('4')));
    assert.ok(state.protectedReleases.includes(releaseName('3')));
    assert.ok(state.protectedReleases.includes(releaseName('4')));
    assert.ok(state.rollbackReferences.includes(tag('3')));
    assert.ok(state.rollbackReferences.includes(tag('9', 'api')));

    write(`${webPath}/published.json`, { webId: imageId('1') });
    assert.throws(() => readRuntimeReleaseState(root), /active web receipt/i);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test('protects the legacy rollback files for the mixed production releases', async () => {
  const { readRuntimeReleaseState, buildRuntimeRetentionReport } =
    await import('./runtime-release-retention.mjs');
  const root = mkdtempSync(join(tmpdir(), 'raui-retention-legacy-'));
  const write = (pathname, value) =>
    writeFileSync(join(root, pathname), JSON.stringify(value));
  const webRevision =
    'e1be67aacd788c39cc2b19b149402037ee7d8efb8ddb7acc7a8e677780b224a0';
  const apiRevision =
    '62d53527ae7ccd82125f6842cb78af8ccb3b12b9e9536a67eea5ad340c5c641a';
  const webName = `portal-work-${webRevision.slice(0, 12)}`;
  const apiName = `portal-work-${apiRevision.slice(0, 12)}`;
  const webPath = `releases/${webName}`;
  const apiPath = `releases/${apiName}`;
  const web = `raui-runtime:${webName}-web`;
  const api = `raui-runtime:${apiName}-api`;
  const previousWeb = `raui-runtime:${apiName}-web`;
  const previousApi = 'raui-runtime:portal-work-26787f18b861-api';
  const legacyApp = `${apiPath}/compose-app.json.previous`;
  try {
    mkdirSync(join(root, webPath), { recursive: true });
    mkdirSync(join(root, apiPath), { recursive: true });
    write('compose-web.json', { services: { web: { image: web } } });
    write('compose-app.json', { services: { api: { image: api } } });
    write(`${webPath}/published.json`, {
      revision: webRevision,
      base: apiRevision,
      web,
      webId: imageId('1'),
      api,
      apiId: imageId('2'),
    });
    write(`${apiPath}/published.json`, {
      revision: apiRevision,
      webId: imageId('3'),
      apiId: imageId('2'),
    });
    write(`${webPath}/compose-web.json.previous`, {
      services: { web: { image: previousWeb } },
    });
    write(legacyApp, { services: { api: { image: previousApi } } });
    const state = readRuntimeReleaseState(root);
    assert.deepEqual(state.active, {
      web: { reference: web, id: imageId('1') },
      api: { reference: api, id: imageId('2') },
    });
    assert.ok(state.protectedReferences.includes(previousWeb));
    assert.deepEqual(
      new Set(state.rollbackReferences),
      new Set([previousWeb, previousApi]),
    );
    const report = buildRuntimeRetentionReport(state, {
      images: [
        image('1', '04', [web]),
        image('2', '03', [api]),
        image('3', '03', [previousWeb]),
        image('4', '02', [previousApi]),
      ],
      containers: [
        ['/raui-public-web', imageId('1'), 'true'],
        ['/raui-public-api', imageId('2'), 'true'],
      ],
    });
    assert.equal(report.retained.length, 4);

    write(legacyApp, { services: { web: { image: previousWeb } } });
    assert.throws(
      () => readRuntimeReleaseState(root),
      /Compose image records are incomplete/i,
    );
    writeFileSync(join(root, legacyApp), '{');
    assert.throws(() => readRuntimeReleaseState(root), /valid JSON/i);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test('withholds the review list if live or configured rollback images cannot be verified', async () => {
  const { buildRuntimeRetentionReport } =
    await import('./runtime-release-retention.mjs');
  const state = {
    active: {
      web: { reference: tag('1'), id: imageId('1') },
      api: { reference: tag('2', 'api'), id: imageId('2') },
    },
    rollbackReferences: [tag('3')],
    protectedReferences: [tag('1'), tag('2', 'api'), tag('3')],
    protectedImageIds: [],
    protectedReleases: [],
  };
  const currentImages = [image('1', '01'), image('2', '02', [tag('2', 'api')])];
  const containers = [
    ['/raui-public-web', imageId('1'), 'true'],
    ['/raui-public-api', imageId('2'), 'true'],
  ];
  assert.throws(
    () =>
      buildRuntimeRetentionReport(state, { images: currentImages, containers }),
    /missing rollback image/i,
  );
  const images = [...currentImages, image('3', '03')];
  assert.throws(
    () =>
      buildRuntimeRetentionReport(state, {
        images,
        containers: containers.slice(1),
      }),
    /active web compose.*disagree/i,
  );
  assert.equal(
    buildRuntimeRetentionReport(state, { images, containers }).retained.length,
    3,
  );
});
