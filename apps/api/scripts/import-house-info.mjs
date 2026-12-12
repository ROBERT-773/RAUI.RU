import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { parse } from 'csv-parse';
import pg from 'pg';

const columns = [
  'address',
  'fias_guid',
  'floors',
  'year',
  'latitude',
  'longitude',
];
const currentYear = new Date().getUTCFullYear();
const [mode, csvPath] = process.argv.slice(2);
if (
  !['--check', '--apply'].includes(mode) ||
  !csvPath ||
  process.argv.length !== 4
)
  throw new Error(
    'Usage: node apps/api/scripts/import-house-info.mjs (--check | --apply) <house-info.csv[.gz]>',
  );

function nullableInteger(input, min, max) {
  if (!input) return null;
  const value = Number(input);
  if (
    !/^\d+$/.test(input) ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    throw new Error('Invalid building fact');
  return value;
}

function nullableCoordinate(input, max) {
  if (!input) return null;
  const value = Number(input);
  if (
    !/^-?\d+(?:\.\d+)?$/.test(input) ||
    !Number.isFinite(value) ||
    Math.abs(value) > max
  )
    throw new Error('Invalid coordinate');
  return value;
}

async function readFacts(write) {
  const input = createReadStream(csvPath);
  const decoded = csvPath.endsWith('.gz') ? createGunzip() : input;
  const parsed = parse({
    bom: true,
    columns(header) {
      if (
        header.length !== columns.length ||
        columns.some((column, i) => header[i] !== column)
      )
        throw new Error('Unexpected house_info CSV header');
      return columns;
    },
    skip_empty_lines: true,
    trim: true,
    max_record_size: 4096,
  });
  input.on('error', (error) => parsed.destroy(error));
  if (decoded !== input) {
    decoded.on('error', (error) => parsed.destroy(error));
    input.pipe(decoded);
  }
  decoded.pipe(parsed);
  const seen = new Set();
  const counts = { houses: 0, floors: 0, year: 0, coordinates: 0 };
  let batch = [];
  try {
    for await (const row of parsed) {
      const { address } = row;
      const fias_guid = row.fias_guid.toLowerCase();
      const floors = nullableInteger(row.floors, 1, 200);
      const year = nullableInteger(row.year, 1000, currentYear);
      const latitude = nullableCoordinate(row.latitude, 90);
      const longitude = nullableCoordinate(row.longitude, 180);
      if (
        address.length < 5 ||
        address.length > 300 ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
          fias_guid,
        ) ||
        seen.has(fias_guid) ||
        (floors === null && year === null) ||
        (latitude === null) !== (longitude === null)
      )
        throw new Error('Invalid or duplicate house');
      seen.add(fias_guid);
      counts.houses++;
      if (floors !== null) counts.floors++;
      if (year !== null) counts.year++;
      if (latitude !== null) counts.coordinates++;
      if (!write) continue;
      batch.push({ address, fias_guid, floors, year, latitude, longitude });
      if (batch.length >= 1000) {
        await write(batch);
        batch = [];
      }
    }
    if (!counts.houses) throw new Error('The CSV is empty');
    if (batch.length) await write(batch);
    return counts;
  } finally {
    input.destroy();
    if (decoded !== input) decoded.destroy();
    parsed.destroy();
  }
}

if (mode === '--check') {
  console.log(JSON.stringify(await readFacts(), null, 2));
} else {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await sql.connect();
  try {
    await sql.query('BEGIN');
    await sql.query("SET LOCAL lock_timeout='5s'");
    const counts = await readFacts((batch) =>
      sql.query(
        `INSERT INTO public.house_info AS houses (address, fias_guid, floors, year, coordinates)
         SELECT address, fias_guid, floors, year,
             CASE WHEN latitude IS NOT NULL THEN
               ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
             END
         FROM jsonb_to_recordset($1::jsonb) AS source(
           address text, fias_guid uuid, floors smallint, year smallint,
           latitude double precision, longitude double precision
         )
         ON CONFLICT (fias_guid) DO UPDATE SET
           address = EXCLUDED.address,
           floors = coalesce(EXCLUDED.floors, houses.floors),
           year = coalesce(EXCLUDED.year, houses.year),
           coordinates = coalesce(EXCLUDED.coordinates, houses.coordinates)`,
        [JSON.stringify(batch)],
      ),
    );
    await sql.query('COMMIT');
    console.log(JSON.stringify(counts, null, 2));
  } catch (error) {
    await sql.query('ROLLBACK');
    throw error;
  } finally {
    await sql.end();
  }
}
