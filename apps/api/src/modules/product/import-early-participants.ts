import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Pool } from 'pg';
import { z } from 'zod';
import { participantSigner } from './early-participant';
import { LAUNCH_CONSENT_VERSION } from './launch-interest-contract';

const timestamp = z.iso.datetime();
const exportRow = z.strictObject({
  email: z
    .string()
    .max(254)
    .regex(
      /^(?:[a-z0-9_'+-]+\.)*[a-z0-9_'+-]*[a-z0-9_+-]@(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/,
    ),
  phone: z.string().regex(/^\+(?:7\d{10}|[1-689]\d{7,14})$/),
  consented_at: timestamp,
  created_at: timestamp,
  consent_version: z.literal(LAUNCH_CONSENT_VERSION),
});

export async function importParticipants(
  pool: Pool,
  lines: AsyncIterable<string> | Iterable<string>,
  cutoff: string,
) {
  if (!timestamp.safeParse(cutoff).success || Date.parse(cutoff) > Date.now())
    throw new Error('Укажите прошедшую границу регистрации в UTC.');
  const before = Date.parse(cutoff),
    signer = participantSigner();
  const totals = { inserted: 0, duplicates: 0, afterCutoff: 0 };
  const sql = await pool.connect();
  try {
    await sql.query('BEGIN');
    await sql.query(
      'INSERT INTO early_participant_keys(version,verifier) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [signer.version, signer.verifier],
    );
    const {
      rows: [key],
    } = await sql.query(
      'SELECT verifier FROM early_participant_keys WHERE version=$1',
      [signer.version],
    );
    if (key?.verifier !== signer.verifier)
      throw new Error('Ключ не совпадает с ключом реестра.');
    let lineNo = 0;
    let batch: {
      digest: string;
      registered_at: string;
      consented_at: string;
    }[] = [];
    async function insertBatch() {
      if (!batch.length) return;
      const saved = await sql.query(
        `INSERT INTO early_participants(key_version,contact_digest,registered_at,consented_at,consent_version)
         SELECT $1,digest,registered_at,consented_at,$2 FROM jsonb_to_recordset($3::jsonb)
         AS v(digest text,registered_at timestamptz,consented_at timestamptz) ORDER BY digest ON CONFLICT DO NOTHING`,
        [signer.version, LAUNCH_CONSENT_VERSION, JSON.stringify(batch)],
      );
      totals.inserted += saved.rowCount ?? 0;
      totals.duplicates += batch.length - (saved.rowCount ?? 0);
      batch = [];
    }
    for await (const line of lines) {
      lineNo++;
      let row: z.infer<typeof exportRow>;
      try {
        if (Buffer.byteLength(line) > 4096) throw Error();
        row = exportRow.parse(JSON.parse(line));
      } catch {
        throw new Error('Некорректная запись в строке ' + lineNo + '.');
      }
      if (
        Date.parse(row.created_at) >= before ||
        Date.parse(row.consented_at) >= before
      ) {
        totals.afterCutoff++;
        continue;
      }
      batch.push({
        digest: signer.contacts(row.email, row.phone),
        registered_at: row.created_at,
        consented_at: row.consented_at,
      });
      if (batch.length === 500) await insertBatch();
    }
    await insertBatch();
    await sql.query('COMMIT');
    return totals;
  } catch (error) {
    await sql.query('ROLLBACK');
    throw error;
  } finally {
    sql.release();
  }
}

async function* privateLines(file: string) {
  const input = await open(file, 'r');
  const stream = input.createReadStream({ encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    yield* lines;
  } finally {
    lines.close();
    stream.destroy();
    await input.close();
  }
}

async function main() {
  const [file, flag, before, ...extra] = process.argv.slice(2);
  if (
    !file ||
    flag !== '--before' ||
    !before ||
    extra.length ||
    !process.env.DATABASE_URL
  )
    throw new Error('Укажите файл JSONL, --before в UTC и DATABASE_URL.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await importParticipants(pool, privateLines(file), before);
    console.log(JSON.stringify(result));
  } finally {
    await pool.end();
  }
}
if (require.main === module) {
  void main().catch((error: unknown) => {
    // Driver and input errors may include paths or contact data. Only known operator messages are printed.
    const safe =
      error instanceof Error &&
      /^(Ключ |Укажите |Некорректная запись в строке \d+\.$)/.test(
        error.message,
      );
    console.error(
      safe
        ? (error as Error).message
        : 'Импорт не выполнен. Проверьте файл, доступ и миграции.',
    );
    process.exitCode = 1;
  });
}
