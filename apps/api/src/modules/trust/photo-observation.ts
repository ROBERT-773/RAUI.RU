import type { Sql } from '../database/database';

// Private, per-media observation, independent of listing history, strikes and
// trust_assessments. Called only on insert, never on a retry or a reused photo.
export async function recordVehicleHint(
  sql: Sql,
  mediaId: string,
  score: number | undefined,
) {
  if (
    score === undefined ||
    !Number.isFinite(score) ||
    score < 0.5 ||
    score > 1
  )
    return;
  await sql.query(
    `INSERT INTO audit_events(actor_id,action,entity_type,entity_id,data)
     VALUES(NULL,'media.vehicle_observed','media',$1,jsonb_build_object('confidence',$2::double precision))`,
    [mediaId, score],
  );
}

// Only compose this into the staff-only media projection, after the scope and
// exact selection for the current edit are resolved. Uses the audit_entity index.
export const privatePhotoHint = `coalesce((
  SELECT jsonb_build_object('vehicleConfidence',a.data->'confidence')
  FROM audit_events a
  WHERE a.entity_type='media' AND a.entity_id=m.id::text
    AND a.action='media.vehicle_observed' AND a.actor_id IS NULL
    AND m.state='ready' AND jsonb_typeof(a.data->'confidence')='number'
  ORDER BY a.id DESC LIMIT 1
),'{}'::jsonb)`;
