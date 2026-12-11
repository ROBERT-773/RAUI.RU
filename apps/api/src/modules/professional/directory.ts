import { z } from 'zod';
import { regionCodeSchema } from '../geo/regions';
import { publicHttpsUrl } from '../listings/external-media';

export const professionalService = z.enum(['buy', 'sell', 'rent']);
export const professionalSpecialization = z.enum([
  'secondary',
  'new_build',
  'commercial',
  'countryside',
]);

const agencyInn = z
  .string()
  .trim()
  .regex(/^(?!00)[0-9]{10}$/)
  .refine((value) => {
    const weights = [2, 4, 10, 3, 5, 9, 4, 6, 8];
    const total = weights.reduce(
      (sum, weight, i) => sum + weight * Number(value[i]),
      0,
    );
    return (total % 11) % 10 === Number(value[9]);
  }, 'Некорректная контрольная цифра ИНН организации');

export const professionalProfileInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    regionCodes: z.array(regionCodeSchema).max(20),
    published: z.boolean(),
    services: z.array(professionalService).max(3).optional(),
    specializations: z.array(professionalSpecialization).max(4).optional(),
    districts: z
      .array(
        z
          .object({
            regionCode: regionCodeSchema,
            name: z.string().trim().min(1).max(100),
          })
          .strict(),
      )
      .max(50)
      .optional(),
    showRating: z.boolean().optional(),
    allowChat: z.boolean().optional(),
    about: z.string().trim().max(3000).optional(),
    publicInn: agencyInn.nullable().optional(),
    websiteUrl: publicHttpsUrl.nullable().optional(),
  })
  .strict();

export interface ProfessionalFacts {
  services: z.infer<typeof professionalService>[];
  specializations: z.infer<typeof professionalSpecialization>[];
  districts: { regionCode: string; name: string }[];
  officeAddresses?: string[];
  showRating?: boolean;
  allowChat?: boolean;
  about?: string;
  publicInn: string | null;
  websiteUrl?: string | null;
}
export interface ProfessionalCard extends ProfessionalFacts {
  imageId: string | null;
  rating: number | null;
  reviewCount: number;
}

// All district names are self-declared against one of the published work regions.
export function professionalDetails(certificatePredicate = 'true') {
  return `ARRAY(SELECT cert.id FROM professional_certificates cert WHERE cert.profile_id=p.id AND ${certificatePredicate} ORDER BY cert.id) AS "certificates",p.show_rating AS "showRating",p.allow_chat AS "allowChat",ARRAY(SELECT DISTINCT office.address FROM organization_offices office
  WHERE office.organization_id=p.agency_id OR EXISTS (
    SELECT 1 FROM memberships member WHERE member.user_id=p.agent_id AND member.active
    AND member.organization_id=office.organization_id AND member.office_id=office.id)
  ORDER BY office.address) AS "officeAddresses",p.about,p.services,p.specializations,p.public_inn AS "publicInn",p.website_url AS "websiteUrl",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('regionCode',r.region_code,'name',d.name)
                            ORDER BY r.region_code,d.name)
            FROM public_professional_regions r
            CROSS JOIN LATERAL unnest(r.district_names) AS d(name) WHERE r.profile_id=p.id),
           '[]'::jsonb) AS districts`;
}
