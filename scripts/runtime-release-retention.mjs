import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const releaseName = /^portal-work-[a-f0-9]{12}$/;
const releaseTag = /^raui-runtime:(portal-work-[a-f0-9]{12})-(web|api)$/;
const fullRevision = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const imageId = /^sha256:[a-f0-9]{64}$/;
const newestReleaseGroups = 3;
const minimumAgeDays = 30;
const minimumAgeMs = minimumAgeDays * 86400 * 1000;
const receiptFiles = [
  'published.json',
  'candidate-ok.json',
  'browser-accepted.json',
  'migration-tested.json',
  'migration-verified.json',
];
const rollbackFiles = {
  'compose-web.previous.json': 'web',
  'compose-web.json.previous': 'web',
  'compose-app.previous.json': 'api',
  'compose-app.json.previous': 'api',
};

function readJson(path, optional = false) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (optional && error.code === 'ENOENT') return undefined;
    throw new Error(
      'Release inventory could not read valid JSON from a release or Compose record',
      { cause: error },
    );
  }
}

function composeImages(compose, requiredService) {
  const services = compose?.services;
  const requiredImage = services?.[requiredService]?.image;
  if (
    !services ||
    typeof services !== 'object' ||
    Array.isArray(services) ||
    (requiredService &&
      (typeof requiredImage !== 'string' ||
        !requiredImage ||
        /\s/.test(requiredImage)))
  ) {
    throw new Error('Compose image records are incomplete');
  }
  return Object.values(services)
    .map((service) => service?.image)
    .filter((reference) => typeof reference === 'string');
}

export function readRuntimeReleaseState(root) {
  const web = readJson(join(root, 'compose-web.json'));
  const app = readJson(join(root, 'compose-app.json'));
  const protectedReferences = [...composeImages(web), ...composeImages(app)];
  const protectedImageIds = [];
  const protectedReleases = [];
  const rollbackReferences = new Set();
  const active = {};
  const releaseRoot = join(root, 'releases');

  for (const [role, compose] of Object.entries({ web, api: app })) {
    const reference = compose.services[role]?.image;
    const match = releaseTag.exec(reference);
    if (!match || match[2] !== role)
      throw new Error(`Unknown active ${role} image reference`);
    const directory = join(releaseRoot, match[1]);
    const receipt = readJson(join(directory, 'published.json'), true);
    const id = receipt?.[`${role}Id`];
    if (
      !fullRevision.test(receipt?.revision) ||
      `portal-work-${receipt.revision.slice(0, 12)}` !== match[1] ||
      !imageId.test(id) ||
      (receipt[role] !== undefined && receipt[role] !== reference)
    ) {
      throw new Error(`Unknown active ${role} receipt or image ID`);
    }
    active[role] = { reference, id };

    if (fullRevision.test(receipt.base)) {
      const base = `portal-work-${receipt.base.slice(0, 12)}`;
      if (base === match[1])
        throw new Error(`Unknown active ${role} rollback revision`);
      protectedReleases.push(base);
      rollbackReferences.add(`raui-runtime:${base}-${role}`);
    }
    for (const [file, service] of Object.entries(rollbackFiles)) {
      const previous = readJson(join(directory, file), true);
      if (previous === undefined) continue;
      const references = composeImages(previous, service);
      protectedReferences.push(...references);
      for (const previousReference of references.filter((ref) =>
        releaseTag.test(ref),
      )) {
        rollbackReferences.add(previousReference);
      }
    }
  }
  for (const { reference } of Object.values(active))
    rollbackReferences.delete(reference);
  if (!rollbackReferences.size)
    throw new Error('No rollback reference found for the active releases');

  for (const directory of readdirSync(releaseRoot, { withFileTypes: true })) {
    if (!releaseName.test(directory.name)) continue;
    if (!directory.isDirectory())
      throw new Error('Ambiguous release directory');

    for (const file of receiptFiles) {
      const receipt = readJson(join(releaseRoot, directory.name, file), true);
      if (receipt === undefined) continue;
      if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
        throw new Error('Invalid release receipt');
      }
      protectedReleases.push(directory.name);
      // Old receipts use the directory revision, while web-only receipts can name a different API.
      for (const field of ['api', 'web']) {
        if (typeof receipt[field] === 'string')
          protectedReferences.push(receipt[field]);
      }
      for (const field of ['apiId', 'webId', 'apiImage', 'webImage']) {
        if (imageId.test(receipt[field]))
          protectedImageIds.push(receipt[field]);
      }
    }
  }
  return {
    active,
    protectedReferences,
    protectedImageIds,
    protectedReleases,
    rollbackReferences: [...rollbackReferences],
  };
}

export function planRuntimeImageRetention({
  images,
  containerImageIds,
  protectedReferences,
  protectedImageIds,
  protectedReleases,
  now = Date.now(),
}) {
  const containerIds = new Set(containerImageIds);
  const references = new Set(protectedReferences);
  const receiptIds = new Set(protectedImageIds);
  const receiptReleases = new Set(protectedReleases);
  const groups = new Map();
  for (const { id, created, tags, digests = [] } of images) {
    const timestamp = Date.parse(created);
    for (const reference of tags) {
      const match = releaseTag.exec(reference);
      if (!match) continue;
      const [, release] = match;
      if (!groups.has(release))
        groups.set(release, { timestamp, entries: [], reasons: new Set() });
      const group = groups.get(release);
      if (!imageId.test(id) || !Number.isFinite(timestamp)) {
        throw new Error('Docker returned incomplete release image metadata');
      }
      group.timestamp = Math.max(group.timestamp, timestamp);
      group.entries.push({ reference, id, created });
      if (containerIds.has(id)) group.reasons.add('container');
      if (
        [id, ...tags, ...digests].some((reference) => references.has(reference))
      )
        group.reasons.add('configured-reference');
      if (receiptIds.has(id) || receiptReleases.has(release))
        group.reasons.add('release-evidence');
      if (tags.length > 1) group.reasons.add('additional-tags');
    }
  }

  const byAge = [...groups.values()].sort(
    (first, second) => second.timestamp - first.timestamp,
  );
  const newestThreshold =
    byAge[newestReleaseGroups - 1]?.timestamp ?? -Infinity;
  const report = { review: [], retained: [] };
  for (const group of groups.values()) {
    if (group.timestamp >= newestThreshold)
      group.reasons.add('newest-release-groups');
    if (group.timestamp > now - minimumAgeMs) group.reasons.add('minimum-age');
    if (group.reasons.size) {
      const reasons = [...group.reasons].sort();
      report.retained.push(
        ...group.entries.map((entry) => ({ ...entry, reasons })),
      );
    } else {
      report.review.push(...group.entries);
    }
  }
  for (const entries of Object.values(report)) {
    entries.sort((first, second) =>
      first.reference.localeCompare(second.reference),
    );
  }
  return report;
}

function docker(args) {
  try {
    return execFileSync('docker', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    }).trim();
  } catch {
    throw new Error(`Docker inventory failed at ${args[0]} ${args[1]}`);
  }
}

function lines(output) {
  return output.split(/\r?\n/).filter(Boolean);
}

function localDockerState() {
  const ids = lines(
    docker([
      'image',
      'ls',
      '-aq',
      '--no-trunc',
      '--filter',
      'reference=raui-runtime:portal-work-*-*',
    ]),
  );
  const containerIds = lines(docker(['container', 'ls', '-aq', '--no-trunc']));
  const images = [...new Set(ids)].map((id) => {
    if (!imageId.test(id))
      throw new Error('Docker returned an invalid image ID');
    const [observed, created, tags, digests] = docker([
      'image',
      'inspect',
      '--format',
      '{{.Id}}\t{{.Created}}\t{{json .RepoTags}}\t{{json .RepoDigests}}',
      id,
    ]).split('\t');
    if (observed !== id)
      throw new Error('Docker images changed during inventory');
    try {
      return {
        id,
        created,
        tags: JSON.parse(tags) ?? [],
        digests: JSON.parse(digests) ?? [],
      };
    } catch {
      throw new Error('Docker returned invalid image tags');
    }
  });
  if (!containerIds.every((id) => /^[a-f0-9]{64}$/.test(id))) {
    throw new Error('Docker returned an invalid container ID');
  }
  const containers = containerIds.length
    ? lines(
        docker([
          'container',
          'inspect',
          '--format',
          '{{.Name}}\t{{.Image}}\t{{.State.Running}}',
          ...containerIds,
        ]),
      ).map((line) => line.split('\t'))
    : [];
  if (
    containers.length !== containerIds.length ||
    containers.some(([, id]) => !imageId.test(id))
  ) {
    throw new Error('Docker returned incomplete container metadata');
  }
  return { images, containers };
}

export function buildRuntimeRetentionReport(state, { images, containers }) {
  for (const [role, { reference, id }] of Object.entries(state.active)) {
    const image = images.find(({ tags }) => tags.includes(reference));
    if (
      image?.id !== id ||
      !containers.some(
        ([name, observed, running]) =>
          name === `/raui-public-${role}` &&
          observed === id &&
          running === 'true',
      )
    ) {
      throw new Error(
        `Active ${role} Compose, receipt and Docker image IDs disagree`,
      );
    }
  }
  for (const reference of state.rollbackReferences) {
    if (!images.some(({ tags }) => tags.includes(reference))) {
      throw new Error(`Docker is missing rollback image ${reference}`);
    }
  }
  const plan = planRuntimeImageRetention({
    ...state,
    images,
    containerImageIds: containers.map(([, id]) => id),
  });
  return {
    mode: 'inventory-only',
    newestReleaseGroups,
    minimumAgeDays,
    ...plan,
  };
}

function main() {
  if (process.argv[2] === '--help' && process.argv.length === 3) {
    console.log('Usage: node scripts/runtime-release-retention.mjs');
    console.log(
      'Prints a read-only retention inventory for the local Docker host and /opt/raui-public.',
    );
    return;
  }
  if (process.argv.length !== 2) throw new Error('Only --help is supported');
  const state = readRuntimeReleaseState('/opt/raui-public');
  const report = buildRuntimeRetentionReport(state, localDockerState());
  console.log(JSON.stringify(report, null, 2));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(`Retention inventory unavailable: ${error.message}`);
    process.exitCode = 1;
  }
}
