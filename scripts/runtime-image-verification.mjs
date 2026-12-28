import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { readdirSync, readlinkSync, readFileSync } from 'node:fs';

// Exact immutable migration set in this source revision; update only when a new
// migration is added. A truncated manifest must not bless an incomplete image.
export const migrationNames = [
  '001_core.sql',
  '002_search_product.sql',
  '003_commerce.sql',
  '004_commerce_reconciliation.sql',
  '005_professional_integrations.sql',
  '006_professional_workflows.sql',
  '007_partner_clients.sql',
  '008_professional_operations.sql',
  '009_ai_trust_analytics.sql',
  '010_analytics_identity_and_trust_geo.sql',
  '011_ai_reported_cost.sql',
  '012_search_queue_observability.sql',
  '013_region_search.sql',
  '014_user_public_id.sql',
  '015_staff_permissions.sql',
  '016_registration_approval.sql',
  '017_phone_otp.sql',
  '018_listing_subscriptions.sql',
  '019_listing_subscription_inbox.sql',
  '020_listing_subscription_daily.sql',
  '021_subscription_visibility_revisions.sql',
  '022_legacy_housing_filters.sql',
  '023_rental_search_terms.sql',
  '024_commercial_property_type.sql',
  '025_commercial_search_attributes.sql',
  '026_rental_utilities_search.sql',
  '027_short_rental_guest_capacity.sql',
  '028_short_rental_availability.sql',
  '029_public_professional_profiles.sql',
  '030_required_kitchen_area.sql',
  '031_countryside_listing_fields.sql',
  '032_required_commercial_type.sql',
  '033_commercial_automatic_gates.sql',
  '034_staff_totp.sql',
];

// A v2 database can carry one additional receipt. It is never an active step.
export const archivedApproval = 'legacy/016_registration_approval.sql';
const archivedChecksum =
  '901bb3dedc01035725d16952e0f1eb5eff3d7b7a1620f54d3a36b79094ecfea8';
export const packagedMigrations = [...migrationNames, archivedApproval];

export async function verifyMigrationLedger(rows, directory) {
  const expected =
    rows.length === migrationNames.length ? migrationNames : packagedMigrations;
  assert.deepEqual(
    rows.map(({ name }) => name).sort(),
    expected,
    'Unexpected migration ledger',
  );
  for (const { name, checksum } of rows) {
    if (name === archivedApproval)
      assert.equal(checksum, archivedChecksum, 'Unknown archived 016 checksum');
    assert.equal(
      createHash('sha256')
        .update(await readFile(resolve(directory, name)))
        .digest('hex'),
      checksum,
      'Unexpected database migration checksum: ' + name,
    );
  }
  return migrationNames.length;
}

export async function verifyMigrationPackage(root) {
  const directory = resolve(root, 'apps/api/migrations');
  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort(),
    migrationNames,
    'Complete migration SQL package required',
  );
  assert.deepEqual(
    await readdir(resolve(directory, 'legacy')),
    ['016_registration_approval.sql'],
    'Unexpected archived migrations',
  );
  const rows = (await readFile(resolve(root, 'migration-sha256.txt'), 'utf8'))
    .trim()
    .split('\n');
  const files = [];
  for (const row of rows) {
    const match = row.match(
      /^([a-f0-9]{64})\s+(apps\/api\/migrations\/(?:legacy\/)?\d+_[a-z0-9_]+\.sql)$/,
    );
    assert.ok(match, 'Invalid migration checksum manifest');
    const [, hash, file] = match;
    const name = file.slice('apps/api/migrations/'.length);
    assert.ok(packagedMigrations.includes(name), 'Unexpected migration file');
    if (name === archivedApproval)
      assert.equal(hash, archivedChecksum, 'Unknown archived 016 checksum');
    files.push(name);
    assert.equal(
      createHash('sha256')
        .update(await readFile(resolve(root, file)))
        .digest('hex'),
      hash,
      'Migration checksum mismatch',
    );
  }
  assert.deepEqual(
    files.sort(),
    packagedMigrations,
    'Complete nonduplicate migration checksum manifest required',
  );
}
export async function assertLocalPortsFree(ports) {
  const reserved = [];
  try {
    for (const port of ports) {
      const server = createServer();
      await new Promise((done, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', done);
      });
      reserved.push(server);
    }
  } catch {
    throw Error(
      'Local runtime ports unavailable; do not start fixtures against existing services',
    );
  } finally {
    await Promise.all(
      reserved.map((server) => new Promise((done) => server.close(done))),
    );
  }
}
export async function cleanupRuntimeResources(actions) {
  const failures = [];
  for (const [name, action] of actions) {
    try {
      await action();
    } catch {
      failures.push(name);
    }
  }
  if (failures.length)
    throw Error(`Runtime cleanup failed: ${failures.join(', ')}`);
}

export function ownsListeningPort(port, pid = 1) {
  try {
    const inodes = new Set(
      readdirSync(`/proc/${pid}/fd`).flatMap((name) => {
        try {
          return [
            readlinkSync(`/proc/${pid}/fd/${name}`).match(
              /^socket:\[(\d+)\]$/,
            )?.[1],
          ];
        } catch {
          return [];
        }
      }),
    );
    return readFileSync('/proc/net/tcp', 'utf8')
      .split('\n')
      .slice(1)
      .map((row) => row.trim().split(/\s+/))
      .some(
        (row) =>
          row[3] === '0A' &&
          parseInt(row[1]?.split(':')[1], 16) === port &&
          inodes.has(row[9]),
      );
  } catch {
    return false;
  }
}
