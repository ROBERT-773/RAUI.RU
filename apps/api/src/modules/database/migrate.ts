import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';
// The launch v2 snapshot shipped only the first ALTER TABLE of upstream 016.
// Accept exactly that transition. All other checksum mismatches remain fatal.
const approvalFile = '016_registration_approval.sql';
const archivedFile = 'legacy/' + approvalFile;
const v2Hash =
  '901bb3dedc01035725d16952e0f1eb5eff3d7b7a1620f54d3a36b79094ecfea8';
const fullHash =
  'b229595bafd2f1eaf9e9e09dacbeb3216597e2a0dcd6cbcc39d6e123239fa4f9';
export async function migrate(
  pool: Pool,
  directory = resolve(process.cwd(), 'migrations'),
) {
  const sql = await pool.connect();
  let locked = false;
  let discard = false;
  let failed = false;
  let failure: unknown;
  const rollback = async () => {
    try {
      await sql.query('ROLLBACK');
    } catch {
      discard = true;
    }
  };
  try {
    // SET LOCAL bounds acquisition without changing pooled session defaults.
    // The session advisory lock survives COMMIT and protects the whole run.
    try {
      await sql.query('BEGIN');
      await sql.query(
        "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'",
      );
      await sql.query(
        "SELECT pg_advisory_lock(hashtextextended('raui:migrations',0))",
      );
      locked = true;
      await sql.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      await sql.query('COMMIT');
    } catch (error) {
      await rollback();
      throw error;
    }
    for (const name of (await readdir(directory))
      .filter((n) => /^\d+_.+\.sql$/.test(n))
      .sort()) {
      const body = await readFile(resolve(directory, name), 'utf8');
      const checksum = createHash('sha256').update(body).digest('hex');
      const existing = (
        await sql.query<{ checksum: string }>(
          'SELECT checksum FROM schema_migrations WHERE name=$1',
          [name],
        )
      ).rows[0];
      if (name === approvalFile) {
        const archived = (
          await sql.query<{ checksum: string }>(
            'SELECT checksum FROM schema_migrations WHERE name=$1',
            [archivedFile],
          )
        ).rows[0];
        if (
          archived &&
          (archived.checksum !== v2Hash ||
            existing?.checksum !== fullHash ||
            checksum !== fullHash ||
            createHash('sha256')
              .update(await readFile(resolve(directory, archivedFile)))
              .digest('hex') !== v2Hash)
        )
          throw new Error('Invalid archived registration receipt');
      }
      const upgradeApproval =
        name === approvalFile &&
        existing?.checksum === v2Hash &&
        checksum === fullHash;
      if (existing && !upgradeApproval) {
        if (existing.checksum !== checksum)
          throw new Error(`Migration checksum changed: ${name}`);
        continue;
      }
      try {
        await sql.query('BEGIN');
        await sql.query(
          "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'",
        );
        // Older checked-in SQL includes an outer BEGIN/COMMIT. Execute its
        // contents within our transaction so schema and checksum stay atomic.
        // The checksum always covers the original immutable source bytes.
        const outer = body.trim().match(/^BEGIN;([\s\S]*)COMMIT;$/i);
        if (upgradeApproval) {
          const legacy = await readFile(
            resolve(directory, archivedFile),
            'utf8',
          );
          const first = body.indexOf('ALTER TABLE users');
          const next = body.indexOf(
            'CREATE TABLE registration_approval_requests',
          );
          if (
            createHash('sha256').update(legacy).digest('hex') !== v2Hash ||
            first < 0 ||
            next <= first ||
            !legacy.trimEnd().endsWith(body.slice(first, next).trimEnd())
          )
            throw new Error('Unexpected legacy registration migration');
          const { rowCount } = await sql.query(
            `SELECT 1 FROM pg_attribute a
             WHERE a.attrelid='users'::regclass AND a.attname='registration_approval_state'
               AND a.atttypid='text'::regtype AND a.attnotnull AND NOT a.attisdropped
               AND EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=a.attrelid
                  AND c.conname='users_registration_approval_state_check' AND c.convalidated)`,
          );
          if (rowCount !== 1) throw new Error('Missing v2 registration state');
          // Keep the old timestamp and checksum under the archived SQL path.
          // Both the remaining DDL and the new canonical receipt commit atomically.
          const moved = await sql.query(
            'UPDATE schema_migrations SET name=$1 WHERE name=$2 AND checksum=$3',
            [archivedFile, name, v2Hash],
          );
          if (moved.rowCount !== 1)
            throw new Error('Registration ledger changed');
          await sql.query(body.slice(next));
        } else await sql.query(outer ? outer[1]! : body);
        await sql.query(
          'INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',
          [name, checksum],
        );
        await sql.query('COMMIT');
      } catch (error) {
        await rollback();
        throw error;
      }
    }
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    try {
      if (locked && !discard)
        await sql.query(
          "SELECT pg_advisory_unlock(hashtextextended('raui:migrations',0))",
        );
    } catch (error) {
      discard = true;
      if (!failed) {
        failed = true;
        failure = error;
      }
    } finally {
      // A failed cleanup must not return a transaction/lock-bearing connection.
      sql.release(discard);
    }
  }
  if (failed) throw failure;
}
if (require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  void migrate(pool)
    .then(() => console.log('Migrations applied'))
    .catch(() => {
      console.error('Migration failed; inspect local database diagnostics');
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
