export const visibleProfessionals = `
        FROM public_professional_regions r
        JOIN public_professional_profiles p ON p.id = r.profile_id
        LEFT JOIN users u ON u.id = p.agent_id
        LEFT JOIN organizations o ON o.id = p.agency_id
        WHERE p.published_at <= now()
          AND ((u.active AND u.role = 'agent'
            AND u.registration_approval_state = 'approved'
            AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL)
            OR (o.active AND o.kind = 'agency'))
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
