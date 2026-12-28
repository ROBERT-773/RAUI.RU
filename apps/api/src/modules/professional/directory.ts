import { configuredProfessionalRegion } from './public-profile-visibility';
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

const professionalName = z.string().trim().min(1).max(120);
const nameComponent = z.string().trim().min(1).max(60);
const firstName = nameComponent.refine(
  (value) => (value.match(/\p{L}/gu)?.length ?? 0) >= 2,
  'Введите имя, в котором есть хотя бы две буквы.',
);
export const professionalNameParts = z
  .object({
    lastName: nameComponent.nullable(),
    firstName: nameComponent,
    middleName: nameComponent.nullable(),
  })
  .strict();
export type ProfessionalNameParts = z.infer<typeof professionalNameParts>;
const namePartsInput = professionalNameParts
  .extend({
    firstName,
    publicStyle: z.enum(['first', 'initial']).optional(),
  })
  .partial({ lastName: true, middleName: true });

export function professionalDisplayName(parts: z.infer<typeof namePartsInput>) {
  const firstSurnameLetter = parts.lastName?.match(/\p{L}/u)?.[0];
  if (parts.publicStyle === 'initial' && firstSurnameLetter)
    return (
      parts.firstName + ' ' + firstSurnameLetter.toLocaleUpperCase('ru') + '.'
    );
  if (parts.publicStyle || !parts.lastName) return parts.firstName;
  return [parts.lastName, parts.firstName, parts.middleName]
    .filter(Boolean)
    .join(' ');
}

export const professionalProfileVersion = z.string().regex(/^[0-9a-f]{64}$/);

const professionalProfileFields = z
  .object({
    expectedProfileVersion: professionalProfileVersion.nullable().optional(),
    regionCodes: z.array(regionCodeSchema).max(20),
    published: z.boolean().optional(),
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

export const professionalAgencyProfileInput = professionalProfileFields.extend({
  name: professionalName,
});

export const professionalExperienceYears = z
  .number()
  .int()
  .min(0)
  .max(80)
  .nullable();

export const professionalProfileInput = z
  .union([
    professionalAgencyProfileInput.extend({
      nameParts: namePartsInput.optional(),
      experienceYears: professionalExperienceYears.optional(),
    }),
    professionalProfileFields.extend({
      name: professionalName.optional(),
      nameParts: namePartsInput,
      experienceYears: professionalExperienceYears.optional(),
    }),
  ])
  .refine((value) => {
    if (!value.nameParts) return true;
    const name = professionalDisplayName(value.nameParts);
    return (
      name.length <= 120 &&
      (value.nameParts.publicStyle !== 'initial' ||
        /\p{L}/u.test(value.nameParts.lastName ?? '')) &&
      (value.name === undefined || name === value.name)
    );
  }, 'Укажите согласованные части имени общей длиной до 120 символов');

export const professionalPublicationInput = z
  .object({
    published: z.boolean(),
    expectedProfileVersion: professionalProfileVersion.optional(),
    expectedImageId: z.uuid().nullable().optional(),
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
  writtenReviewCount: number;
}

// All district names are self-declared against one of the published work regions.
export function professionalDetails(ownProfile = false) {
  const certificates = `FROM professional_certificates cert WHERE cert.profile_id=p.id ${ownProfile ? '' : 'AND cert.published'}`;
  return `ARRAY(SELECT cert.id ${certificates} ORDER BY cert.id) AS "certificates",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',cert.id,'published',cert.published,'mediaType',cert.media_type,'title',cert.title)
    ORDER BY cert.id) ${certificates}), '[]'::jsonb) AS "certificateDocuments",
  p.show_rating AS "showRating",p.allow_chat AS "allowChat",ARRAY(SELECT DISTINCT office.address FROM organization_offices office
  WHERE office.organization_id=p.agency_id OR EXISTS (
    SELECT 1 FROM memberships member WHERE member.user_id=p.agent_id AND member.active
    AND member.organization_id=office.organization_id AND member.office_id=office.id)
  ORDER BY office.address) AS "officeAddresses",p.about,p.services,p.specializations,p.public_inn AS "publicInn",p.website_url AS "websiteUrl",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('regionCode',r.region_code,'name',d.name)
                            ORDER BY r.region_code,d.name)
            FROM public_professional_regions r
            CROSS JOIN LATERAL unnest(r.district_names) AS d(name) WHERE r.profile_id=p.id ${ownProfile ? '' : 'AND ' + configuredProfessionalRegion}),
           '[]'::jsonb) AS districts`;
}
