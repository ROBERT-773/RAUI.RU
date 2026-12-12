import { link, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const [inputFile, outputFile] = process.argv.slice(2);
if (!inputFile || !outputFile || resolve(inputFile) === resolve(outputFile))
  throw new Error(
    'Usage: node add-address-spatial-index.mjs input.sqlite output.sqlite',
  );

const output = resolve(outputFile);
const workDirectory = await mkdtemp(join(dirname(output), '.address-rtree-'));
const prepared = join(workDirectory, 'addresses.sqlite');
try {
  const source = new DatabaseSync(resolve(inputFile), { readOnly: true });
  try {
    if (source.prepare('PRAGMA user_version').get()?.user_version !== 1)
      throw new Error('Expected an OSM address index with schema version 1');
    await backup(source, prepared);
  } finally {
    source.close();
  }

  const db = new DatabaseSync(prepared);
  try {
    db.exec(`
      BEGIN;
      DROP TABLE IF EXISTS address_rtree;
      CREATE VIRTUAL TABLE address_rtree
        USING rtree(id,min_lon,max_lon,min_lat,max_lat);
      INSERT INTO address_rtree
        SELECT id, longitude, longitude, latitude, latitude FROM addresses;
      COMMIT;
    `);
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw new Error('SQLite integrity check failed');
  } finally {
    db.close();
  }
  await link(prepared, output);
} finally {
  await rm(prepared, { force: true });
  await rmdir(workDirectory);
}
