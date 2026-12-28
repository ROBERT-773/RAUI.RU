export const visibleProfessionals = `
        FROM public_professional_regions r
        JOIN public_professional_profiles p ON p.id = r.profile_id
        LEFT JOIN organizations o ON o.id = p.agency_id
        JOIN users u ON u.id = COALESCE(p.agent_id, o.created_by)
        WHERE p.published_at <= now()
          AND u.active AND u.registration_approval_state = 'approved'
          AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
          AND ((p.agent_id IS NOT NULL AND u.role = 'agent')
            OR (o.active AND o.kind = 'agency' AND u.role IN ('agency', 'admin')
              AND EXISTS (
                SELECT 1 FROM memberships m
                WHERE m.organization_id = o.id AND m.user_id = u.id
                  AND m.active AND m.role = 'owner'
              )))
`;
