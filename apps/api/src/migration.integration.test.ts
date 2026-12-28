import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { migrate } from './modules/database/migrate';
const migrations = resolve(
  execFileSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  }).trim(),
  'apps/api/migrations',
);
const original = 'ff0094589a2835304ff994053e69daca276bb3ed';
const launch = '9d2ec36614a6b4de60f9c8f23a1a99f21bcc73b7';
const additions = [
  '012_search_queue_observability.sql',
  '013_region_search.sql',
  '014_user_public_id.sql',
  '015_staff_permissions.sql',
  '016_registration_approval.sql',
  '029_public_professional_profiles.sql',
];
const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
function testDatabase() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.match(url.pathname, /^\/raui_test_[a-z0-9_]+$/);
  assert.equal(process.env.NODE_ENV, 'test');
  return url;
}
test('Populated current-master upgrade preserves facts, ledger, PostGIS and sequence identity', async () => {
  await checkUpgrade(testDatabase(), original, 11);
});

test('Populated launch baseline 9d2ec366 upgrades from 12 to 17 unchanged and repeatably', async () => {
  await withEmptyDatabase((url) => checkUpgrade(url, launch, 12));
});

async function withEmptyDatabase(run: (url: URL) => Promise<void>) {
  const url = testDatabase();
  const admin = new Pool({ connectionString: url.toString() });
  const name = 'raui_test_' + randomUUID().replaceAll('-', '');
  try {
    await admin.query('CREATE DATABASE ' + quote(name));
    try {
      url.pathname = '/' + name;
      await run(url);
    } finally {
      await admin.query('DROP DATABASE ' + quote(name) + ' WITH (FORCE)');
    }
  } finally {
    await admin.end();
  }
}

test('Upgrading the v2 approval column preserves its receipt, account, pending state and profile', async () => {
  await withEmptyDatabase(async (url) => {
    const pool = new Pool({ connectionString: url.toString() });
    try {
      const old = '116b1476432131061b73bb50c847f3c15cf4cfbc';
      const dir = resolve(process.env.LOCAL_PRIVATE_DIR!, 'migrations-v2');
      const file = '016_registration_approval.sql';
      await mkdir(dir, { recursive: true });
      const names = execFileSync(
        'git',
        ['ls-tree', '--full-tree', '--name-only', old + ':apps/api/migrations'],
        { encoding: 'utf8' },
      )
        .trim()
        .split(/\r?\n/);
      assert.equal(names.length, 15);
      for (const name of names) {
        const bytes = execFileSync('git', [
          'cat-file',
          'blob',
          old + ':apps/api/migrations/' + name,
        ]);
        assert.deepEqual(
          bytes,
          await readFile(
            resolve(migrations, name === file ? 'legacy' : '.', name),
          ),
        );
        await writeFile(resolve(dir, name), bytes);
      }
      await migrate(pool, dir);
      const getLedger = async () =>
        (await pool.query('SELECT * FROM schema_migrations ORDER BY name'))
          .rows;
      const prior = await getLedger();
      const {
        rows: [account],
      } = await pool.query(
        "INSERT INTO users(email,password_hash,display_name,role,registration_approval_state) VALUES('upgrade-v2@example.test','fixture-only','V2','agent','pending') RETURNING id",
      );
      const {
        rows: [profile],
      } = await pool.query(
        "INSERT INTO public_professional_profiles(agent_id,display_name) VALUES($1,'Old profile') RETURNING id",
        [account.id],
      );
      // A conflicting table forces the transition to roll back, including the old receipt.
      await pool.query(
        'CREATE TABLE registration_approval_requests (placeholder int)',
      );
      await assert.rejects(migrate(pool, migrations), /already exists/);
      assert.deepEqual(
        (await getLedger()).find((r) => r.name === file),
        prior.find((r) => r.name === file),
      );
      await pool.query('DROP TABLE registration_approval_requests');
      await migrate(pool, migrations);
      const ledger = await getLedger();
      assert.equal(ledger.length, 18);
      for (const r of prior) {
        const name = r.name === file ? 'legacy/' + file : r.name;
        assert.deepEqual(
          ledger.find((item) => item.name === name),
          { ...r, name },
        );
      }
      assert.equal(
        ledger.find((item) => item.name === file).checksum,
        createHash('sha256')
          .update(await readFile(resolve(migrations, file)))
          .digest('hex'),
      );
      const {
        rows: [row],
      } = await pool.query(
        'SELECT u.public_id,u.registration_approval_state,p.id FROM users u JOIN public_professional_profiles p ON p.agent_id=u.id WHERE u.id=$1',
        [account.id],
      );
      assert.equal(row.id, profile.id);
      assert.equal(row.registration_approval_state, 'pending');
      assert.match(row.public_id, /^[1-9]\d*$/);
      await pool.query(
        'INSERT INTO registration_approval_requests(user_id) VALUES ($1)',
        [account.id],
      );
      await pool.query(
        "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES ($1,'registration.read',$1)",
        [account.id],
      );
      await migrate(pool, migrations);
      assert.deepEqual(await getLedger(), ledger);
    } finally {
      await pool.end();
    }
  });
});

async function checkUpgrade(url: URL, baseline: string, count: 11 | 12) {
  const pool = new Pool({ connectionString: url.toString() });
  try {
    const directory = resolve(
      process.env.LOCAL_PRIVATE_DIR!,
      'migrations-' + baseline,
    );
    await mkdir(directory, { recursive: true });
    const names = (await readdir(migrations))
      .filter(
        (name) =>
          /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= count,
      )
      .sort();
    assert.equal(names.length, count);
    for (const name of names) {
      const bytes = execFileSync('git', [
        'cat-file',
        'blob',
        `${baseline}:apps/api/migrations/${name}`,
      ]);
      assert.deepEqual(
        await readFile(resolve(migrations, name)),
        bytes,
        `Immutable baseline ${name}`,
      );
      await writeFile(resolve(directory, name), bytes);
    }
    await migrate(pool, directory);
    const user = randomUUID(),
      address = randomUUID(),
      property = randomUUID(),
      source = randomUUID(),
      listing = randomUUID();
    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at) VALUES($1,'upgrade@example.test','fixture-only','RC upgrade','owner',now(),now())",
      [user],
    );
    await pool.query(
      "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'RC fixture','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
      [address],
    );
    await pool.query(
      "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,'{\"area\":50}')",
      [property, user, address],
    );
    await pool.query(
      "INSERT INTO listing_sources(id,kind) VALUES($1,'direct')",
      [source],
    );
    await pool.query(
      "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at) VALUES($1,$2,$3,$4,'sale',10000000,'RC upgrade','published',now())",
      [listing, property, source, user],
    );
    await pool.query(
      "INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1,'rc.fixture','listing',$2)",
      [user, listing],
    );
    await pool.query(
      'INSERT INTO ai_budget_days(day,reserved_micros,spent_micros,uncertain_micros) VALUES(CURRENT_DATE,13,17,19)',
    );
    await pool.query(
      "INSERT INTO ai_usage(capability,mode,reason,attempts,latency_ms,cost_micros,input_tokens,output_tokens,prompt_version,model_version,rule_version,cost_basis,unknown_cost_attempts,uncertain_micros) VALUES('search','ai','fixture',1,1,17,2,3,'fixture','fixture','fixture','reported_only',1,19)",
    );
    await pool.query(
      "UPDATE search_jobs SET updated_at=now()-interval '10 minutes' WHERE listing_id=$1",
      [listing],
    );
    await pool.query(
      'INSERT INTO listing_history(listing_id,actor_id,event,after_data) VALUES($1,$2,\'created\',\'{"fixture":"upgrade"}\')',
      [listing, user],
    );
    await pool.query(
      'INSERT INTO notification_preferences(user_id,in_app,email,sms,push,transactional) VALUES($1,false,true,false,true,false)',
      [user],
    );
    const addedTables = [
      'staff_permission_grants',
      'registration_approval_requests',
      'public_professional_profiles',
      'public_professional_regions',
    ];
    const snapshot = async (legacyOnly = false) => {
      const tables = (
        await pool.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations' ORDER BY tablename",
        )
      ).rows;
      const facts = [];
      for (const { tablename } of tables) {
        if (legacyOnly && addedTables.includes(tablename)) continue;
        let data = 'to_jsonb(t)';
        if (legacyOnly) {
          if (tablename === 'search_jobs' && count === 11)
            data += "-'enqueued_at'";
          if (tablename === 'addresses') data += "-'region_code'";
          if (tablename === 'users')
            data += "-'registration_approval_state'-'public_id'";
        }
        const rows = (
          await pool.query(
            `SELECT ${data} AS data FROM public.${quote(tablename)} t ORDER BY (${data})::text`,
          )
        ).rows;
        facts.push({
          table: tablename,
          count: rows.length,
          hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
        });
      }
      const sequences = [];
      for (const config of (
        await pool.query(
          "SELECT sequencename,data_type::text,start_value,min_value,max_value,increment_by,cycle,cache_size FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename",
        )
      ).rows) {
        if (legacyOnly && config.sequencename === 'users_public_id_seq')
          continue;
        const state = (
          await pool.query(
            `SELECT last_value::text,is_called FROM public.${quote(config.sequencename)}`,
          )
        ).rows[0];
        sequences.push({ ...config, ...state });
      }
      return {
        facts,
        sequences,
        geometry: (
          await pool.query(
            "SELECT encode(ST_AsEWKB(point),'hex') AS ewkb,ST_SRID(point) AS srid,PostGIS_Version() AS version FROM addresses ORDER BY id",
          )
        ).rows,
      };
    };
    const before = await snapshot();
    const ledger = (
      await pool.query('SELECT * FROM schema_migrations ORDER BY name')
    ).rows;
    assert.deepEqual(
      ledger.map(({ name }) => name),
      names,
    );
    await migrate(pool, migrations);
    const upgradedLedger = (
      await pool.query('SELECT * FROM schema_migrations ORDER BY name')
    ).rows;
    assert.equal(upgradedLedger.length, 17);
    assert.deepEqual(upgradedLedger.slice(0, count), ledger);
    assert.deepEqual(
      upgradedLedger.slice(11).map(({ name }) => name),
      additions,
    );
    for (const { name, checksum } of upgradedLedger.slice(11)) {
      assert.equal(
        checksum,
        createHash('sha256')
          .update(await readFile(resolve(migrations, name)))
          .digest('hex'),
      );
    }
    assert.deepEqual(await snapshot(true), before);
    const {
      rows: [oldAccount],
    } = await pool.query('SELECT public_id FROM users WHERE id=$1', [user]);
    assert.match(oldAccount.public_id, /^[1-9]\d*$/);
    await assert.rejects(
      pool.query('UPDATE users SET public_id=DEFAULT WHERE id=$1', [user]),
      /immutable/,
    );
    const upgraded = await snapshot();
    for (const table of addedTables)
      assert.equal(upgraded.facts.find((row) => row.table === table)?.count, 0);
    assert.deepEqual(
      (
        await pool.query(
          `SELECT a.region_code, l.region_code AS indexed_region, u.registration_approval_state
         FROM addresses a CROSS JOIN public_search_listings l CROSS JOIN users u
         WHERE a.id=$1 AND l.id=$2 AND u.id=$3`,
          [address, listing, user],
        )
      ).rows,
      [
        {
          region_code: null,
          indexed_region: null,
          registration_approval_state: 'approved',
        },
      ],
    );
    await migrate(pool, migrations);
    assert.deepEqual(
      (await pool.query('SELECT * FROM schema_migrations ORDER BY name')).rows,
      upgradedLedger,
    );
    assert.deepEqual(await snapshot(), upgraded);
    if (count === 11) {
      const queue = (
        await pool.query(
          'SELECT enqueued_at=updated_at AS preserved FROM search_jobs WHERE listing_id=$1',
          [listing],
        )
      ).rows[0];
      assert.equal(queue.preserved, true);
    }
    const registered = (
      await pool.query(
        "INSERT INTO users(email,password_hash,display_name,role) VALUES('after@example.test','fixture-only','New agent','agent') RETURNING id,registration_approval_state,public_id",
      )
    ).rows[0];
    assert.equal(registered.registration_approval_state, 'approved');
    assert.notEqual(registered.public_id, oldAccount.public_id);
    const profile = (
      await pool.query(
        "INSERT INTO public_professional_profiles(agent_id,display_name) VALUES($1,'New agent') RETURNING id,published_at",
        [registered.id],
      )
    ).rows[0];
    assert.equal(profile.published_at, null);
    await pool.query(
      "INSERT INTO public_professional_regions(profile_id,region_code) VALUES($1,'moscow')",
      [profile.id],
    );
    await assert.rejects(pool.query('UPDATE audit_events SET action=action'));
    await assert.rejects(pool.query('DELETE FROM audit_events'));
    await assert.rejects(
      pool.query('UPDATE listing_history SET event=event'),
      /History is append-only/,
    );
    await assert.rejects(
      pool.query('DELETE FROM listing_history'),
      /History is append-only/,
    );
    const next = (
      await pool.query(
        "INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1,'rc.after-upgrade','listing',$2) RETURNING id",
        [user, listing],
      )
    ).rows[0];
    assert.ok(BigInt(next.id) > 1n);
  } finally {
    await pool.end();
  }
}
