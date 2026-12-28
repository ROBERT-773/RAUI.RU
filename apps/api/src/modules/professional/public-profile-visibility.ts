import { configuredRegions, regionCodeSchema } from '../geo/regions';
import type { Sql } from '../database/database';

// A public agent identity does not grant an agency account any new role.
// Recheck the membership at publication, media changes and after loss of access.
const activeOwner = `SELECT 1 FROM organizations owned
  JOIN memberships ownership ON ownership.organization_id=owned.id
  WHERE owned.kind='agency' AND owned.active AND ownership.active
    AND ownership.role='owner' AND ownership.user_id=u.id`;

export async function canManagePersonalCard(
  sql: Sql,
  actor: { id: string; role: string },
) {
  if (actor.role === 'agent') return true;
  if (actor.role !== 'agency') return false;
  const { rows } = await sql.query(
    `SELECT 1 FROM users u WHERE u.id=$1 AND u.active
       AND u.role='agency' AND u.registration_approval_state='approved'
       AND EXISTS (${activeOwner} FOR SHARE OF owned,ownership)`,
    [actor.id],
  );
  return rows.length === 1;
}

// The immutable event and published_at share one database transaction timestamp.
// An old publication as a standalone agent must not promote a new agency owner.
export const ownerPublished = `EXISTS (
    SELECT 1 FROM audit_events consent
    WHERE consent.entity_type='professional_profile' AND consent.entity_id=p.id::text
      AND consent.action='professional.owner.published' AND consent.actor_id=p.agent_id
      AND consent.created_at=p.published_at
  )`;

// Only the immutable local catalogue, validated to ASCII identifiers, supplies
// this constant. Request parameters are always bound separately.
const configuredCodes = configuredRegions()
  .codes()
  .map((code) => {
    const valid = regionCodeSchema.parse(code);
    return "'" + valid.replaceAll("'", "''") + "'";
  })
  .join(',');

export const configuredProfessionalRegion = `r.region_code IN (${configuredCodes})`;

export const visibleProfessionals = `
        FROM public_professional_regions r
        JOIN public_professional_profiles p ON p.id = r.profile_id
        LEFT JOIN users u ON u.id = p.agent_id
        LEFT JOIN organizations o ON o.id = p.agency_id
        WHERE p.published_at <= now()
          AND ${configuredProfessionalRegion}
          AND ((u.active AND (u.role = 'agent' OR (u.role='agency' AND ${ownerPublished} AND EXISTS (${activeOwner})))
            AND u.registration_approval_state = 'approved'
            AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL)
            OR (o.active AND o.kind = 'agency' AND EXISTS (
              SELECT 1 FROM users creator
              JOIN memberships membership ON membership.user_id=creator.id
                AND membership.organization_id=o.id AND membership.active
                AND membership.role='owner'
              WHERE creator.id=o.created_by AND creator.active
                AND creator.role IN ('agency','admin')
                AND creator.registration_approval_state='approved'
                AND creator.phone_verified_at IS NOT NULL
                AND creator.email_verified_at IS NOT NULL
            )))
`;

// The same portfolio underlies a profile, the directory and listing author cards.
export function professionalListingOwner(profile: 'p' | 'profile') {
  return `((${profile}.agent_id IS NOT NULL AND l.seller_id = ${profile}.agent_id)
        OR (${profile}.agency_id IS NOT NULL AND l.organization_id = ${profile}.agency_id))`;
}

export const publicProfessionalListingCount = `(
  SELECT count(*)::int FROM listings l JOIN public_search_listings v ON v.id=l.id
  WHERE ${professionalListingOwner('p')}
)`;

export function publicAffiliatedAgencies(
  agentId: 'i.agent_id' | 'profile.agent_id',
) {
  return `SELECT DISTINCT p.id,p.display_name AS name
          ${visibleProfessionals} AND p.agency_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.user_id=${agentId} AND m.organization_id=p.agency_id AND m.active
          )`;
}

/** Linked legacy accounts can predate today's profile. For an agency require a matching agency owner and organization name. */
export const profileRegistrationMonth = `to_char(coalesce((
  SELECT legacy.registered_at FROM legacy_registration_accounts legacy
  JOIN users linked ON linked.id=legacy.account_id
  WHERE legacy.registered_at <= now() AND
    (legacy.account_id=p.agent_id OR
     (p.agency_id=o.id AND linked.id=o.created_by AND linked.role='agency' AND lower(trim(legacy.display_name))=lower(trim(o.name))))
  LIMIT 1
),u.created_at,o.created_at) AT TIME ZONE 'Europe/Moscow','YYYY-MM')`;
