export interface ListingExternalMedia {
  videoUrl?: string;
  virtualTourUrl?: string;
}

export interface PartnerCommission {
  type: 'percent' | 'fixed';
  amount: number;
}

export interface PublicRentalTerms {
  availableFrom?: string;
  availableUntil?: string;
  deposit?: number;
  commission?: number;
  commissionFixed?: number;
  utilitiesIncluded?: boolean;
  utilitiesByMeter?: boolean;
  childrenPolicy?: 'Да' | 'Нет';
  petsPolicy?: 'Да' | 'Нет';
  smokingPolicy?: 'Да' | 'Нет';
  prepayment?: 'Без предоплаты' | '1 месяц' | '2 месяца' | '3 месяца и более';
  guestCapacity?: number;
  minimumNights?: number;
}

export type SaleType = 'direct' | 'alternative';

export interface PublicSaleTerms {
  saleType?: SaleType;
  ownershipPeriod?: string;
  ownerCount?: string;
  registeredResidents?: string;
  negotiable?: boolean;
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
export interface SearchDefinition {
  nearby?:
    { latitude: number; longitude: number; radiusMeters: number } | undefined;
  travelTime?: TravelTimeFilter | undefined;
  ruralPath?: string | undefined;
  regionCode?: string | undefined;
  metroStations?: string[] | undefined;
  q?: string | undefined;
  category?: string | undefined;
  dealType?: 'sale' | 'long_rent' | 'short_rent' | undefined;
  hasPhotos?: boolean | undefined;
  saleType?: SaleType | undefined;
  prepayment?: PublicRentalTerms['prepayment'] | undefined;
  price?: { min?: number; max?: number };
  pricePerM2?: { min?: number; max?: number };
  attributes?: Record<
    string,
    string | boolean | { min?: number; max?: number }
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
  longitude: number;
  latitude: number;
  attributes: Record<string, unknown>;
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
