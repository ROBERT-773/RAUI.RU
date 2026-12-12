import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { parse, uuid } from '../../common/security';
import { Database } from '../database/database';
import { feedProvider } from './contracts';
import { xmlFeedMaxItems } from './feed-limits';

const kinds = ['added', 'missing', 'returned', 'price_changed'] as const;
const kindSchema = z.enum(kinds);
export const comparisonQuery = z
  .object({
    kind: kindSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    after: z.string().min(1).max(4096).optional(),
  })
  .strict();
const counts = z.object({
  added: z.number(),
  missing: z.number(),
  returned: z.number(),
  price_changed: z.number(),
});
const item = z.object({
  kind: kindSchema,
  externalReference: z.string(),
  title: z.string().nullable(),
  listingId: uuid,
  previousPrice: z.number().nullable(),
  currentPrice: z.number().nullable(),
});
export const comparisonResponse = z.object({
  status: z.enum(['available', 'unavailable']),
  reason: z
    .enum(['run_not_eligible', 'no_previous_run', 'incomplete_history'])
    .nullable(),
  previousRunId: uuid.nullable(),
  counts: counts.nullable(),
  items: z.array(item),
  nextCursor: z.string().nullable(),
});
type Comparison = z.infer<typeof comparisonResponse>;
type Item = z.infer<typeof item>;
type Kind = Item['kind'];
type Reason = NonNullable<Comparison['reason']>;
type Feed = {
  id: string;
  format: string;
  transport: { kind: string; linkSlot?: boolean; provider?: string };
};

function unavailable(
  reason: Reason,
  previousRunId: string | null = null,
): Comparison {
  return {
    status: 'unavailable',
    reason,
    previousRunId,
    counts: null,
    items: [],
    nextCursor: null,
  };
}

function readCursor(
  token: string | undefined,
  run: string,
  kind: Kind | undefined,
) {
  if (!token) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.toString('base64url') !== token) throw new Error();
    const value = z
      .tuple([uuid, kindSchema.nullable(), z.string().min(1).max(1000)])
      .parse(JSON.parse(bytes.toString('utf8')));
    if (
      value[0] !== run ||
      value[1] !== (kind ?? null) ||
      value[2].includes('\0')
    )
      throw new Error();
    return value[2];
  } catch {
    throw new BadRequestException('Invalid report cursor');
  }
}

// Only immutable rows from completed publications are compared. A skipped file does not
// constitute a withdrawal and a later manual edit to a listing must not rewrite a report.
const compareRows = `WITH snapshots AS MATERIALIZED (
  SELECT i.run_id, i.external_reference, i.listing_id, i.status, i.publication_result,
         (CASE WHEN $3::boolean THEN lower(i.external_reference) ELSE i.external_reference END) COLLATE "C" AS key,
         CASE WHEN jsonb_typeof(i.payload->'price')='number' THEN (i.payload->>'price')::numeric END AS price,
         CASE WHEN jsonb_typeof(i.payload->'title')='string' THEN left(i.payload->>'title',200) END AS title
  FROM professional_import_items i WHERE i.run_id IN ($1::uuid,$2::uuid)
), integrity AS (
  SELECT count(*) FILTER (WHERE run_id=$1)=$4::integer AND count(*) FILTER (WHERE run_id=$2)=$5::integer
     AND count(*)=count(DISTINCT (run_id,key)) AND count(*)=count(DISTINCT (run_id,listing_id))
     AND bool_and(status='upserted' AND publication_result IS NOT NULL AND listing_id IS NOT NULL
                  AND price IS NOT NULL AND price>0 AND price<=99999999999999 AND price=round(price,2)) AS complete
  FROM snapshots
), new_file AS (
  SELECT * FROM snapshots WHERE run_id=$1
), old_file AS (
  SELECT * FROM snapshots WHERE run_id=$2
), compared AS MATERIALIZED (
  SELECT coalesce(n.key,o.key) AS key, coalesce(n.external_reference,o.external_reference) AS reference,
         coalesce(n.listing_id,o.listing_id) AS listing_id, CASE WHEN n.key IS NULL THEN o.title ELSE n.title END AS title,
         n.price AS current_price, o.price AS previous_price,
         CASE WHEN n.key IS NULL THEN 'missing' WHEN o.key IS NULL THEN 'appeared' ELSE 'price_changed' END AS action
  FROM new_file n FULL JOIN old_file o ON o.key=n.key
  WHERE n.key IS NULL OR o.key IS NULL OR n.price<>o.price
), earlier AS (
  SELECT DISTINCT ON (a.listing_id) a.listing_id,
         CASE WHEN jsonb_typeof(i.payload->'price')='number' THEN (i.payload->>'price')::numeric END AS price
  FROM compared a JOIN professional_import_items i ON i.listing_id=a.listing_id
  JOIN professional_import_runs r ON r.id=i.run_id JOIN professional_import_runs p ON p.id=$2
  WHERE a.action='appeared' AND r.feed_id=p.feed_id AND r.source_version=p.source_version
    AND (r.created_at,r.id)<(p.created_at,p.id) AND r.mode='apply' AND r.status='succeeded'
    AND i.status='upserted' AND i.publication_result IS NOT NULL
    AND (CASE WHEN $3 THEN lower(i.external_reference) ELSE i.external_reference END) COLLATE "C"=a.key
  ORDER BY a.listing_id,r.created_at DESC,r.id DESC
), changes AS MATERIALIZED (
  SELECT c.key, c.reference, c.title, c.listing_id, c.current_price,
         coalesce(c.previous_price,e.price) AS previous_price,
         CASE WHEN c.action<>'appeared' THEN c.action WHEN e.listing_id IS NULL THEN 'added' ELSE 'returned' END AS kind
  FROM compared c LEFT JOIN earlier e ON e.listing_id=c.listing_id AND c.action='appeared'
), page AS (
  SELECT key, reference AS "externalReference", listing_id AS "listingId", title,
         kind, previous_price AS "previousPrice", current_price AS "currentPrice"
  FROM changes WHERE ($6::text IS NULL OR kind=$6) AND ($7::text IS NULL OR key>$7 COLLATE "C")
  ORDER BY key LIMIT $8::integer
)
SELECT (SELECT complete FROM integrity) AS complete,
       jsonb_build_object('added', count(*) FILTER(WHERE kind='added'),
         'missing',count(*) FILTER(WHERE kind='missing'),'returned',count(*) FILTER(WHERE kind='returned'),
         'price_changed',count(*) FILTER(WHERE kind='price_changed')) AS counts,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('key',key,'item',to_jsonb(page)-'key') ORDER BY key),'[]'::jsonb) FROM page) AS items
FROM changes`;
export async function compareFeedRun(
  db: Database,
  feed: Feed,
  runId: string,
  query: unknown,
): Promise<Comparison> {
  const run = parse(uuid, runId);
  const page = parse(comparisonQuery, query);
  const after = readCursor(page.after, run, page.kind);
  const [pair] = await db.rows<{
    mode: string;
    status: string;
    version: number | null;
    total: unknown;
    previousId: string | null;
    previousTotal: unknown;
  }>(
    `SELECT r.mode,r.status,r.source_version AS version,r.stats->'total' AS total,
            p.id AS "previousId",p.stats->'total' AS "previousTotal"
     FROM professional_import_runs r LEFT JOIN LATERAL (
       SELECT p.id,p.stats FROM professional_import_runs p
       WHERE p.feed_id=r.feed_id AND p.source_version=r.source_version AND p.mode='apply'
         AND p.status='succeeded' AND (p.created_at,p.id)<(r.created_at,r.id)
       ORDER BY p.created_at DESC,p.id DESC LIMIT 1
     ) p ON true WHERE r.id=$1 AND r.feed_id=$2`,
    [run, feed.id],
  );
  if (!pair) throw new NotFoundException();
  if (
    pair.mode !== 'apply' ||
    pair.status !== 'succeeded' ||
    pair.version === null ||
    feed.format !== 'xml' ||
    feed.transport.kind !== 'https' ||
    feed.transport.linkSlot !== true ||
    !feedProvider.safeParse(feed.transport.provider).success
  )
    return unavailable('run_not_eligible');
  if (!pair.previousId) return unavailable('no_previous_run');
  const total = z.number().int().min(1).max(xmlFeedMaxItems);
  if (
    !total.safeParse(pair.total).success ||
    !total.safeParse(pair.previousTotal).success
  )
    return unavailable('incomplete_history', pair.previousId);

  const [result] = await db.rows<{
    complete: boolean;
    counts: NonNullable<Comparison['counts']>;
    items: { key: string; item: Item }[];
  }>(compareRows, [
    run,
    pair.previousId,
    feed.transport.provider === 'cian',
    pair.total,
    pair.previousTotal,
    page.kind ?? null,
    after,
    page.limit + 1,
  ]);
  if (!result?.complete)
    return unavailable('incomplete_history', pair.previousId);
  const slice = result.items.slice(0, page.limit);
  const nextCursor =
    result.items.length > page.limit
      ? Buffer.from(
          JSON.stringify([
            run,
            page.kind ?? null,
            slice[slice.length - 1]!.key,
          ]),
        ).toString('base64url')
      : null;
  return {
    status: 'available',
    reason: null,
    previousRunId: pair.previousId,
    counts: result.counts,
    items: slice.map((entry) => entry.item),
    nextCursor,
  };
}
