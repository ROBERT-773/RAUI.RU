export const serviceLabels = {
  buy: 'Покупка',
  sell: 'Продажа',
  rent: 'Аренда',
} as const;
export const specializationLabels = {
  secondary: 'Вторичное жильё',
  new_build: 'Новостройки',
  commercial: 'Коммерческая недвижимость',
  countryside: 'Загородная недвижимость',
} as const;

export type Service = keyof typeof serviceLabels;
export type Specialization = keyof typeof specializationLabels;
export const maxProfessionalExperienceYears = 80;
const experiencePlural = new Intl.PluralRules('ru-RU');
const experienceUnits: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'год',
  few: 'года',
};

export function validProfessionalExperience(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= maxProfessionalExperienceYears
  );
}

export function professionalExperienceLabel(years?: number | null) {
  if (!validProfessionalExperience(years)) return null;
  if (years === 0) return 'В недвижимости меньше года';
  return `В недвижимости ${years} ${experienceUnits[experiencePlural.select(years)] ?? 'лет'}`;
}

export type ProfessionalFields = {
  services?: Service[];
  specializations?: Specialization[];
  districts?: { regionCode: string; name: string }[];
  officeAddresses?: string[];
  showRating?: boolean;
  allowChat?: boolean;
  certificates?: string[];
  certificateDocuments?: ProfessionalCertificate[];
  about?: string;
  publicInn?: string | null;
  websiteUrl?: string | null;
  rating?: number | null;
  reviewCount?: number;
  writtenReviewCount?: number;
  listingCount?: number;
};
export type ProfessionalCertificate = {
  id: string;
  published: boolean;
  mediaType: 'image/webp' | 'application/pdf';
  title?: string | null;
};

export function professionalCertificates(
  profile: ProfessionalFields,
): ProfessionalCertificate[] {
  return (
    profile.certificateDocuments ??
    (profile.certificates ?? []).map((id) => ({
      id,
      published: true,
      mediaType: 'image/webp',
    }))
  );
}
export type DirectoryFilters = {
  q?: string;
  service?: Service;
  specialization?: Specialization;
  district?: string;
  agency?: string;
};
export type PageQuery = Record<string, string | string[] | undefined>;
export type ProfessionalKind = 'agent' | 'agency';
export type ProfessionalDeal = 'sale' | 'rent';
export type DirectoryLayout = 'list' | 'tiles';
export const directoryResultAnchors = {
  profile: 'professional-result-',
  reviews: 'professional-result-reviews-',
  listings: 'professional-result-listings-',
  compose: 'professional-result-compose-',
} as const;
export type DirectoryEntry = keyof typeof directoryResultAnchors;

export function directoryEntry(value: PageQuery[string]): DirectoryEntry {
  return value === 'reviews' || value === 'listings' || value === 'compose'
    ? value
    : 'profile';
}

export function directorySource(query: string, entry: DirectoryEntry) {
  if (entry === 'profile') return query;
  const source = new URLSearchParams(query);
  source.set('entry', entry);
  return source.toString();
}

export function directoryLayout(value: PageQuery[string]): DirectoryLayout {
  return value === 'tiles' ? 'tiles' : 'list';
}

export function professionalDeal(value: PageQuery[string]) {
  return value === 'sale' || value === 'rent' ? value : '';
}

function text(value: PageQuery[string], max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

const profileUuid =
  /^(?:[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

export function directoryFilters(query: PageQuery): DirectoryFilters {
  const q = text(query.q, 120),
    district = text(query.district, 100);
  const service = text(query.service, 12),
    specialization = text(query.specialization, 20);
  const agency = typeof query.agency === 'string' ? query.agency : '';
  return {
    ...(q && { q }),
    ...(district && { district }),
    ...(profileUuid.test(agency) && { agency: agency.toLowerCase() }),
    ...(Object.hasOwn(serviceLabels, service) && {
      service: service as Service,
    }),
    ...(Object.hasOwn(specializationLabels, specialization) && {
      specialization: specialization as Specialization,
    }),
  };
}

export function pageNumber(value: PageQuery[string]) {
  return typeof value === 'string' && /^[1-9][0-9]{0,8}$/.test(value)
    ? Number(value)
    : 1;
}

export function directoryParams(
  region: string | undefined,
  kind: ProfessionalKind,
  filters: DirectoryFilters,
  page = 1,
  layout: DirectoryLayout = 'list',
) {
  const params = new URLSearchParams({ kind, ...filters });
  if (kind === 'agency') params.delete('agency');
  params.set('region', region ?? 'all');
  if (page > 1) params.set('page', String(page));
  if (layout === 'tiles') params.set('layout', layout);
  return params.toString();
}

export function validPublicInn(value: string) {
  if (!/^(?!00)\d{10}$/.test(value)) return false;
  const weights = [2, 4, 10, 3, 5, 9, 4, 6, 8];
  const checksum =
    (weights.reduce((sum, weight, i) => sum + Number(value[i]) * weight, 0) %
      11) %
    10;
  return checksum === Number(value[9]);
}
