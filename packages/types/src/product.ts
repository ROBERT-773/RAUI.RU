import {
  isLongRentHousing,
  listingCategories,
  type RentalCommissionPayer,
  type rentalPrepayments,
} from '@raui/types/listing-schema';
export * from '@raui/types/listing-schema';

export interface ListingExternalMedia {
  videoUrl?: string;
  virtualTourUrl?: string;
}

export interface PartnerCommission {
  type: 'percent' | 'fixed';
  amount: number;
}

export const longRentDurations = ['year_or_longer', 'several_months'] as const;
export type LongRentDuration = (typeof longRentDurations)[number];

export const houseOffers = ['whole', 'part'] as const;
export type HouseOffer = (typeof houseOffers)[number];

export const apartmentAccessibilityCategories = [
  'apartment',
  'secondary',
  'new_build',
] as const;
export const accessibilitySearchCodes = [
  'accessible_building_entrance',
  'accessible_unit_entrance',
  'accessible_elevator_90cm',
  'accessibility_lift_platform',
] as const;

export function supportsAccessibilitySearch(
  category?: string,
  categoryGroup?: string,
): boolean {
  return category
    ? apartmentAccessibilityCategories.some((code) => code === category)
    : categoryGroup === 'apartments_for_sale';
}

export const commercialLeaseTypes = ['direct', 'sublease'] as const;
export type CommercialLeaseType = (typeof commercialLeaseTypes)[number];

export const commercialInfrastructureLabels = {
  commercial_has_car_wash: 'Автомойка',
  commercial_has_auto_service: 'Автосервис',
  commercial_has_pharmacy: 'Аптека',
  commercial_has_tailor: 'Ателье',
  commercial_has_atm: 'Банкомат',
  commercial_has_pool: 'Бассейн',
  commercial_has_buffet: 'Буфет',
  commercial_has_exhibition_warehouse: 'Выставочно-складской комплекс',
  commercial_has_hotel: 'Гостиница',
  commercial_has_cafe: 'Кафе',
  commercial_has_cinema: 'Кинотеатр',
  commercial_has_conference_hall: 'Конференц-зал',
  commercial_has_medical_center: 'Медицинский центр',
  commercial_has_minimarket: 'Минимаркет',
  commercial_has_notary: 'Нотариальная контора',
  commercial_has_bank: 'Отделение банка',
  commercial_has_park: 'Парк',
  commercial_has_restaurant: 'Ресторан',
  commercial_has_beauty_salon: 'Салон красоты',
  commercial_has_warehouses: 'Складские помещения',
  commercial_has_canteen: 'Столовая',
  commercial_has_supermarket: 'Супермаркет',
  commercial_has_shopping_area: 'Торговая зона',
  commercial_has_fitness: 'Фитнес-центр',
  commercial_has_photo_studio: 'Фотостудия',
  commercial_has_reception: 'Центральный ресепшен',
} as const;
export type CommercialInfrastructureCode =
  keyof typeof commercialInfrastructureLabels;

export function isCommercialInfrastructureCode(
  code: string,
): code is CommercialInfrastructureCode {
  return Object.hasOwn(commercialInfrastructureLabels, code);
}

export function supportsCommercialLeaseType(
  dealType?: string,
  category?: string | null,
): boolean {
  return dealType === 'long_rent' && category === 'commercial';
}

export function supportsHouseOffer(
  dealType?: string,
  category?: string | null,
): boolean {
  return (
    category === 'house' && (dealType === 'sale' || dealType === 'long_rent')
  );
}

export const longRentDurationCategories = [
  'land',
  'commercial',
  'parking',
  'apartment',
  'room',
  'aparthotel',
  'new_build',
  'secondary',
  'house',
  'townhouse',
] as const;

export function supportsLongRentDuration(category?: string | null): boolean {
  return longRentDurationCategories.some((code) => code === category);
}

export interface PublicRentalTerms {
  commercialVat?: 'included' | 'excluded' | 'exempt';
  commercialExpenses?: 'included' | 'separate';
  commercialExpenseAmount?: number;
  commercialRatePerMetre?: number;
  availableFrom?: string;
  availableUntil?: string;
  vacantFrom?: string;
  checkInTime?: string;
  checkOutTime?: string;
  deposit?: number;
  commission?: number;
  commissionFixed?: number;
  commissionPayer?: RentalCommissionPayer;
  utilitiesIncluded?: boolean;
  utilitiesByMeter?: boolean;
  utilitiesFullBill?: true;
  childrenPolicy?: 'Да' | 'Нет';
  petsPolicy?: 'Да' | 'Нет';
  smokingPolicy?: 'Да' | 'Нет';
  prepayment?: (typeof rentalPrepayments)[number];
  longRentDuration?: LongRentDuration;
  guestCapacity?: number;
  minimumNights?: number;
}

export const maxRentalMoveInBudget = 999_999_999_999_999;
export const rentalBudgetCategories = listingCategories.filter((category) =>
  isLongRentHousing('long_rent', category),
);

export function supportsRentalBudgetSearch(
  dealType?: string,
  category?: string,
  categoryGroup?: string,
) {
  return (
    dealType === 'long_rent' &&
    !categoryGroup &&
    (!category || isLongRentHousing(dealType, category))
  );
}

/** Missing commission is not evidence that the tenant pays nothing. */
export function rentalNoCommission(terms?: PublicRentalTerms | null) {
  if (!terms) return undefined;
  const { commissionFixed, commission, commissionPayer } = terms;
  if (commissionFixed !== undefined) {
    if (!Number.isFinite(commissionFixed) || commissionFixed <= 0)
      return undefined;
    return commissionPayer === 'owner';
  }
  if (
    commission === undefined ||
    !Number.isFinite(commission) ||
    commission < 0 ||
    commission > 100
  )
    return undefined;
  return commission === 0 || commissionPayer === 'owner';
}

// Use the decimal representation of the input so half a kopeck always
// rounds up. Multiplication in binary first would lose cases such as 32768.70 × 15%.
function roundedProduct(value: number, multiplier: bigint, divisor = 1n) {
  const [digits, power = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = digits!.split('.');
  const shift = Number(power) - fraction.length;
  const numerator =
    BigInt(whole! + fraction) * multiplier * 10n ** BigInt(Math.max(0, shift));
  const denominator = divisor * 10n ** BigInt(Math.max(0, -shift));
  return (numerator + denominator / 2n) / denominator;
}

/** Prepayment covers the first month. Open-ended terms cannot be priced exactly. */
export function rentalMoveInBreakdown(
  monthlyRent: string | number,
  terms?: PublicRentalTerms | null,
) {
  const months =
    terms?.prepayment === '1 месяц'
      ? 1
      : terms?.prepayment === '2 месяца'
        ? 2
        : terms?.prepayment === '3 месяца'
          ? 3
          : 0;
  if (months === 0 || !terms) return null;
  const rent = Number(monthlyRent);
  const { deposit, commission, commissionFixed } = terms;
  if (
    !Number.isFinite(rent) ||
    rent <= 0 ||
    deposit === undefined ||
    !Number.isFinite(deposit) ||
    deposit < 0
  )
    return null;
  const noCommission = rentalNoCommission(terms);
  if (noCommission === undefined) return null;
  const monthly = roundedProduct(rent, 100n);
  const prepaid = monthly * BigInt(months);
  const security = roundedProduct(deposit, 100n);
  const fee = noCommission
    ? 0n
    : commissionFixed !== undefined
      ? roundedProduct(commissionFixed, 100n)
      : roundedProduct(commission!, monthly, 100n);
  // At 2^46 roubles neighbouring representable amounts are more than
  // one kopeck apart. Never present that approximation as an exact total.
  const total = prepaid + security + fee;
  if (monthly === 0n || total >= 2n ** 46n * 100n) return null;
  return {
    prepaid: Number(prepaid) / 100,
    deposit: Number(security) / 100,
    fee: Number(fee) / 100,
    total: Number(total) / 100,
  };
}

export function rentalMoveInAmount(
  monthlyRent: string | number,
  terms?: PublicRentalTerms | null,
) {
  return rentalMoveInBreakdown(monthlyRent, terms)?.total ?? null;
}

export type SaleType = 'direct' | 'alternative';

export interface PublicSaleTerms {
  saleType?: SaleType;
  ownershipPeriod?: string;
  ownerCount?: string;
  registeredResidents?: string;
  negotiable?: boolean;
}

export const newBuildCompletionStatuses = [
  'under_construction',
  'completed',
] as const;
export type NewBuildCompletionStatus =
  (typeof newBuildCompletionStatuses)[number];

export const newBuildFinishes = [
  'none',
  'pre_fine',
  'fine',
  'fine_with_furniture',
] as const;
export type NewBuildFinish = (typeof newBuildFinishes)[number];

export const newBuildSaleContracts = [
  'participation',
  'housing_cooperative',
  'assignment',
  'preliminary',
  'investment',
] as const;
export type NewBuildSaleContract = (typeof newBuildSaleContracts)[number];

export interface PublicNewBuildFacts {
  completionStatus?: NewBuildCompletionStatus;
  completionYear?: number;
  completionQuarter?: number;
  finish?: NewBuildFinish;
  saleContract?: NewBuildSaleContract;
}

export interface NewBuildCompletionFilter {
  completed?: true;
  years?: number[];
  fromYear?: number;
}

export function supportsNewBuildSearch(
  definition: Pick<SearchDefinition, 'category' | 'categoryGroup' | 'dealType'>,
): boolean {
  return (
    definition.dealType === 'sale' &&
    (definition.category === 'new_build' ||
      (definition.category === undefined &&
        definition.categoryGroup === 'apartments_for_sale'))
  );
}

export type RuralCatalogLink = { key: string; name: string };
export type RuralCatalogPage = {
  key: string;
  title: string;
  regionCode: string | null;
  areaName: string | null;
  cityName: string | null;
  breadcrumbs: RuralCatalogLink[];
  children: RuralCatalogLink[];
  shared: boolean;
  category: string | null;
};

export type TravelTimeFilter = {
  latitude: number;
  longitude: number;
  mode: 'pedestrian' | 'bicycle' | 'auto';
  minutes: 10 | 15 | 20 | 30 | 45;
};
export type TravelCoverage = {
  label: string;
  sourceUrl: string;
  attribution: string;
  attributionUrl: string;
};
export type TravelArea = {
  geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] };
  coverage: TravelCoverage;
};
export const roomAttributeCodes = [
  'rooms_in_apartment',
  'rooms_for_rent',
  'room_area',
] as const;
export type RoomAttributeCode = (typeof roomAttributeCodes)[number];
export type RoomAttributes = Partial<Record<RoomAttributeCode, number>>;
export const parkingUnitTypes = ['garage', 'parking_space', 'box'] as const;
export const parkingFacilityTypes = [
  'ground',
  'multilevel',
  'underground',
] as const;
export const parkingStatuses = ['owned', 'cooperative', 'negotiable'] as const;
export type ParkingUnitType = (typeof parkingUnitTypes)[number];
export type ParkingFacilityType = (typeof parkingFacilityTypes)[number];
export type ParkingStatus = (typeof parkingStatuses)[number];

export type SearchNumericAttribute = {
  min?: number;
  max?: number;
  in?: number[];
};
export type SearchEnumAttribute = { in: string[]; min?: never; max?: never };
export interface SearchDistrict {
  locality: string;
  district: string;
}

export interface SearchGeoArea {
  regionCode: string;
  districts?: SearchDistrict[] | undefined;
}

export const maxGeoAreas = 8;
export const maxSearchDistricts = 32;

export function normalizeGeoAreas(areas: SearchGeoArea[]): SearchGeoArea[] {
  const grouped = new Map<string, Map<string, SearchDistrict> | null>();
  for (const { regionCode, districts } of areas) {
    if (!districts) {
      grouped.set(regionCode, null);
      continue;
    }
    const current = grouped.get(regionCode);
    if (current === null) continue;
    const pairs = current ?? new Map<string, SearchDistrict>();
    for (const district of districts) {
      pairs.set(
        JSON.stringify([district.locality, district.district]),
        district,
      );
    }
    grouped.set(regionCode, pairs);
  }
  return [...grouped.keys()].sort().map((regionCode) => {
    const pairs = grouped.get(regionCode);
    return pairs
      ? {
          regionCode,
          districts: [...pairs.keys()].sort().map((key) => pairs.get(key)!),
        }
      : { regionCode };
  });
}

export interface SearchDefinition {
  nearby?:
    { latitude: number; longitude: number; radiusMeters: number } | undefined;
  travelTime?: TravelTimeFilter | undefined;
  ruralPath?: string | undefined;
  regionCode?: string | undefined;
  geoAreas?: SearchGeoArea[] | undefined;
  metroStations?: string[] | undefined;
  q?: string | undefined;
  category?: string | undefined;
  categoryGroup?: 'apartments_for_sale' | undefined;
  dealType?: 'sale' | 'long_rent' | 'short_rent' | undefined;
  hasPhotos?: boolean | undefined;
  saleType?: SaleType | undefined;
  prepayment?: PublicRentalTerms['prepayment'] | undefined;
  moveInMax?: number | undefined;
  noCommission?: boolean | undefined;
  longRentDuration?: LongRentDuration | undefined;
  houseOffer?: HouseOffer | undefined;
  commercialLeaseTypes?: CommercialLeaseType[] | undefined;
  commercialInfrastructure?: CommercialInfrastructureCode[] | undefined;
  countryGasAvailable?: true | undefined;
  newBuildCompletion?: NewBuildCompletionFilter | undefined;
  newBuildFinishes?: NewBuildFinish[] | undefined;
  newBuildSaleContracts?: NewBuildSaleContract[] | undefined;
  price?: { min?: number; max?: number };
  pricePerM2?: { min?: number; max?: number };
  commercialRentPricePerM2Year?: { min?: number; max?: number } | undefined;
  attributes?: Record<
    string,
    string | boolean | SearchNumericAttribute | SearchEnumAttribute
  >;
  locality?: string | undefined;
  district?: string | undefined;
  districts?: string[] | undefined;
  developerId?: string | undefined;
  complexId?: string | undefined;
  sellerType?: 'owner' | 'agent' | 'agency' | 'developer' | 'admin' | undefined;
  sourceType?: 'direct' | 'agency' | 'developer' | 'feed' | 'api' | undefined;
  publishedAfter?: string | undefined;
  sort?:
    | 'relevance'
    | 'newest'
    | 'oldest'
    | 'price_asc'
    | 'price_desc'
    | 'price_m2_asc'
    | 'price_m2_desc'
    | 'area_desc'
    | 'metro_walk_asc'
    | 'street_asc';
  bounds?: [number, number, number, number];
  polygon?: [number, number][] | undefined;
  limit?: number;
  cursor?: string | undefined;
}
export type ApartmentPriceEstimate = {
  asOf: string;
  search: SearchDefinition;
} & (
  | { status: 'insufficient' }
  | {
      status: 'available';
      sampleSizeFloor: number;
      range: { low: number; high: number };
    }
);
export interface ListingMetrics {
  views: number;
}

export interface ListingCard {
  published_at?: string;
  seller_type?: string;
  region_code?: string | null;
  availabilityConfirmedAt?: string;
  rentalTerms?: PublicRentalTerms;
  moveInAmount?: number;
  noCommission?: boolean;
  overview?: {
    metrics?: ListingMetrics;
    previousPrice?: number;
    excerpt?: string;
    complexName?: string;
    organizationName?: string;
    contactName?: string;
    videoUrl?: string;
    callsAllowed?: boolean;
    messagesAllowed?: boolean;
    profiles?: {
      id: string;
      name: string;
      kind: 'agency' | 'agent';
      imageId: string | null;
      registeredMonth: string | null;
      rating: number | null;
      listingCount?: number;
    }[];
  };
  id: string;
  title: string;
  price: number;
  price_per_m2: number | null;
  deal_type: string;
  category: string;
  address: string;
  locality: string;
  district: string;
  longitude: number | null;
  latitude: number | null;
  attributes: Record<string, unknown>;
  newBuild?: PublicNewBuildFacts;
  houseOffer?: HouseOffer;
  commercialLeaseType?: CommercialLeaseType;
  /** Present in multi-photo search responses. Older servers return a single cover in media. */
  photoCount?: number;
  media: { id: string; url: string }[];
}
export interface SearchPage {
  items: ListingCard[];
  cursor: string | null;
  total: number;
  totalIsEstimate: boolean;
  facets: Record<string, unknown>;
}
export interface MapMarker {
  id: string;
  count: number;
  longitude: number;
  latitude: number;
  minPrice: number;
  listingIds: string[];
}
export interface SearchMapResult {
  infrastructureAvailable?: true;
  travelTimeAvailable?: true;
  travelCoverage?: TravelCoverage;
  travelArea?: TravelArea;
  markers: MapMarker[];
  matched: number;
  truncated: boolean;
  /** West, south, east, north of all eligible results, or null for empty/partial results. */
  extent?: NonNullable<SearchDefinition['bounds']> | null;
}
export type AnalyticsEvent =
  | { type: 'search_performed'; resultCount: number }
  | {
      type:
        | 'result_viewed'
        | 'listing_viewed'
        | 'favorite_added'
        | 'favorite_removed'
        | 'contact_initiated';
      listingId: string;
    }
  | { type: 'filter_changed'; fields: string[] }
  | { type: 'mode_changed'; mode: 'map' | 'list' };
export interface AnalyticsAdapter {
  emit(event: AnalyticsEvent): void;
}
export interface GeoProvider {
  boundaries(
    kind: 'district' | 'okrug',
    locality: string,
  ): Promise<GeoJSONFeature[]>;
  pois(bounds: [number, number, number, number]): Promise<GeoJSONFeature[]>;
}
export interface GeoJSONFeature {
  type: 'Feature';
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}
export type InfrastructureCategory =
  'school' | 'kindergarten' | 'pharmacy' | 'clinic' | 'shop' | 'parking';
export interface InfrastructurePoint extends GeoJSONFeature {
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: {
    id: string;
    category: InfrastructureCategory;
    name: string | null;
  };
}
export interface InfrastructureLayers {
  configured: boolean;
  categories: InfrastructureCategory[];
  pois: InfrastructurePoint[];
  boundaries: GeoJSONFeature[];
  truncated: boolean;
  attribution?: { text: string; url: string; sourceUrl?: string };
}
export type AccountNotification = {
  id: string;
  read_at: string | null;
  created_at: string;
} & (
  | { kind: 'message'; thread_id: string }
  | { kind: 'support.ticket'; ticket_id: string }
  | {
      kind: 'subscription.listing.price_drop';
      listing_id: string;
      event: {
        kind: 'price_drop';
        previousPriceMinor: number;
        priceMinor: number;
      };
    }
  | {
      kind: 'subscription.listing.availability';
      listing_id: string;
      event: { kind: 'availability'; available: boolean };
    }
);
