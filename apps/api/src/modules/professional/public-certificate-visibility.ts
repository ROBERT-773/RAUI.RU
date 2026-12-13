import type { QueryResultRow } from 'pg';
import type { Database } from '../database/database';

type InlineCertificatePredicate =
  'cert.image IS NOT NULL' | 'cert.image IS NOT NULL AND cert.published';

export function publicCertificateRows<T extends QueryResultRow>(
  db: Database,
  statement: (predicate: InlineCertificatePredicate) => string,
  params: unknown[],
) {
  return db.transaction(async (sql) => {
    // Keep ADD COLUMN from changing the privacy contract between the two reads.
    // Reading pg_attribute avoids converting the legacy image bytes to JSON.
    await sql.query(
      'LOCK TABLE professional_certificates IN ACCESS SHARE MODE',
    );
    const [schema] = await db.rows<{ has_visibility: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_catalog.pg_attribute
         WHERE attrelid='professional_certificates'::regclass
           AND attname='published' AND attnum > 0 AND NOT attisdropped
       ) AS has_visibility`,
      [],
      sql,
    );
    if (!schema) throw new Error('Certificate visibility schema not found');
    const predicate = schema.has_visibility
      ? 'cert.image IS NOT NULL AND cert.published'
      : 'cert.image IS NOT NULL';
    return db.rows<T>(statement(predicate), params, sql);
  });
}
