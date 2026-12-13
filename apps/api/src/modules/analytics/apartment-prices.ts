import { z } from 'zod';
import type {
  ApartmentPriceEstimate,
  SearchDefinition,
} from '@raui/types/product';
import type { Database } from '../database/database';
import {
  nearbyPredicate,
  nearbySchema,
  publicOfferSource,
} from '../search/nearby';
import { parse } from '../../common/security';

export const apartmentPriceInput = nearbySchema
  .pick({ latitude: true, longitude: true })
  .extend({
    rooms: z.number().int().min(0).max(50),
    area: z.number().positive().max(10000).multipleOf(0.01),
  })
  .strict();
const numericRange = z.object({ min: z.number(), max: z.number() });
const comparisonSearch = z.object({
  category: z.literal('apartment'),
  dealType: z.literal('sale'),
  nearby: nearbySchema,
  publishedAfter: z.iso.datetime(),
  attributes: z.object({ rooms: numericRange, area: numericRange }),
});
const dateAndSearch = z.object({
  asOf: z.iso.date(),
  search: comparisonSearch,
});
export const apartmentPriceResponse = z.discriminatedUnion('status', [
  dateAndSearch.extend({ status: z.literal('insufficient') }),
  dateAndSearch.extend({
    status: z.literal('available'),
    sampleSizeFloor: z.number().int().min(5),
    range: z.object({ low: z.number(), high: z.number() }),
  }),
]);

export async function apartmentPrices(
  db: Database,
  body: unknown,
): Promise<ApartmentPriceEstimate> {
  const { latitude, longitude, rooms, area } = parse(apartmentPriceInput, body);
  const now = new Date();
  const asOf = now.toISOString().slice(0, 10),
    publishedAfter = new Date(now.valueOf() - 30 * 86400000).toISOString();
  const nearby = { latitude, longitude, radiusMeters: 2000 };
  const hundredths = Math.round(area * 100);
  const range = { min: (hundredths * 8) / 1000, max: (hundredths * 12) / 1000 };
  const search: SearchDefinition = {
    category: 'apartment',
    dealType: 'sale',
    nearby,
    publishedAfter,
    attributes: { rooms: { min: rooms, max: rooms }, area: range },
  };
  const values: unknown[] = [
    rooms,
    range.min,
    range.max,
    publishedAfter,
    now.toISOString(),
    area,
  ];
  const distance = nearbyPredicate(
    nearby,
    (value) => {
      values.push(value);
      return '$' + values.length;
    },
    'v.point',
  );
  const [row] = await db.rows<{ sample: number; low: number; high: number }>(
    `
    WITH RECURSIVE offers AS MATERIALIZED (
      SELECT v.id,v.published_at,v.price_per_m2,l.seller_id,
        CASE WHEN NULLIF(btrim(p.unit_number),'') IS NOT NULL
             THEN jsonb_build_array('unit',v.region_code,lower(btrim(v.locality)),lower(btrim(v.address)),lower(btrim(p.unit_number)))
             ELSE jsonb_build_array('property',p.id) END AS home
      FROM public_search_listings v JOIN listings l ON l.id=v.id JOIN properties p ON p.id=l.property_id
      JOIN listing_sources s ON s.id=l.source_id
      WHERE v.category='apartment' AND v.deal_type='sale'
        AND v.published_at BETWEEN $4::timestamptz AND $5::timestamptz
        AND v.price_per_m2>0 AND v.attributes @> jsonb_build_object('rooms',$1::integer)
        AND CASE WHEN jsonb_typeof(v.attributes->'area')='number'
                 THEN (v.attributes->>'area')::numeric END BETWEEN $2 AND $3
        AND ${publicOfferSource}
        AND ${distance}
    ), homes AS MATERIALIZED (
      SELECT o.*,first_value(id) OVER(PARTITION BY home ORDER BY published_at DESC,id) AS representative FROM offers o
    ), reviewed_pairs AS (
      SELECT DISTINCT ON (least(d.listing_id,d.candidate_id), greatest(d.listing_id,d.candidate_id))
        a.representative AS id,b.representative AS other,r.decision
      FROM duplicate_candidates d JOIN homes a ON a.id=d.listing_id JOIN homes b ON b.id=d.candidate_id
      JOIN duplicate_reviews r ON r.candidate_id=d.id
      WHERE a.representative<>b.representative
      ORDER BY least(d.listing_id,d.candidate_id),greatest(d.listing_id,d.candidate_id),r.created_at DESC,r.id DESC
    ), links AS (
      SELECT id,other FROM reviewed_pairs WHERE decision='confirmed_duplicate'
    ), edges AS (
      SELECT id,other FROM links UNION SELECT other,id FROM links
    ), connected(id,member) AS (
      SELECT id,id FROM homes WHERE id=representative UNION SELECT c.id,e.other FROM connected c JOIN edges e ON e.id=c.member
    ), groups AS (
      SELECT id,min(member::text) AS group_id FROM connected GROUP BY id
    ), comparable AS (
      SELECT DISTINCT ON(g.group_id) o.price_per_m2,o.seller_id
      FROM offers o JOIN groups g ON g.id=o.id ORDER BY g.group_id,o.published_at DESC,o.id
    )
    SELECT ((count(*)/5)*5)::int AS sample,
      round((percentile_cont(.25) WITHIN GROUP(ORDER BY price_per_m2)*$6::float8)::numeric)::float8 AS low,
      round((percentile_cont(.75) WITHIN GROUP(ORDER BY price_per_m2)*$6::float8)::numeric)::float8 AS high
    FROM comparable HAVING count(*)>=5 AND count(DISTINCT seller_id)>=3
  `,
    values,
  );
  return row
    ? {
        status: 'available',
        asOf,
        search,
        sampleSizeFloor: row.sample,
        range: { low: row.low, high: row.high },
      }
    : { status: 'insufficient', asOf, search };
}
