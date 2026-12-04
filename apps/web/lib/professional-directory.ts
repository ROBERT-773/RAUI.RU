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
export type ProfessionalFields = {
  services?: Service[];
  specializations?: Specialization[];
  districts?: { regionCode: string; name: string }[];
  officeAddresses?: string[];
  showRating?: boolean;
  allowChat?: boolean;
  certificates?: string[];
  about?: string;
  publicInn?: string | null;
  websiteUrl?: string | null;
  rating?: number | null;
  reviewCount?: number;
  listingCount?: number;
};
export type DirectoryFilters = {
  q?: string;
  service?: Service;
  specialization?: Specialization;
  district?: string;
};
export type PageQuery = Record<string, string | string[] | undefined>;
export type ProfessionalKind = 'agent' | 'agency';

function text(value: PageQuery[string], max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function directoryFilters(query: PageQuery): DirectoryFilters {
  const q = text(query.q, 120),
    district = text(query.district, 100);
  const service = text(query.service, 12),
    specialization = text(query.specialization, 20);
  return {
    ...(q && { q }),
    ...(district && { district }),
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
) {
  const params = new URLSearchParams({ kind, ...filters });
  params.set('region', region ?? 'all');
  if (page > 1) params.set('page', String(page));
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
