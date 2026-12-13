import { z } from 'zod';
export const publicOfferSource = `NOT (s.metadata @> '{"test":true}' OR s.metadata @> '{"synthetic":true}' OR s.metadata @> '{"fixture":true}')`;

export const nearbySchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radiusMeters: z.number().int().min(1).max(50000),
  })
  .strict();

/** The wider envelope uses the existing geometry index. ST_DWithin measures on WGS84 in metres. */
export function nearbyPredicate(
  nearby: z.infer<typeof nearbySchema>,
  bind: (value: number) => string,
  column: 'point' | 'v.point',
) {
  const { longitude, latitude, radiusMeters } = nearby;
  const latitudeMargin = radiusMeters / 109000;
  const extreme = Math.min(90, Math.abs(latitude) + latitudeMargin);
  const longitudeMargin = Math.min(
    180,
    latitudeMargin / Math.cos((extreme * Math.PI) / 180),
  );
  const crosses =
    longitude - longitudeMargin < -180 || longitude + longitudeMargin > 180;
  const bounds = [
    crosses ? -180 : longitude - longitudeMargin,
    Math.max(-90, latitude - latitudeMargin),
    crosses ? 180 : longitude + longitudeMargin,
    Math.min(90, latitude + latitudeMargin),
  ];
  return `(${column} && ST_MakeEnvelope(${bounds.map(bind).join(',')},4326)
    AND ST_DWithin(${column}::geography,ST_SetSRID(ST_MakePoint(${bind(longitude)},${bind(latitude)}),4326)::geography,${bind(radiusMeters)}))`;
}
