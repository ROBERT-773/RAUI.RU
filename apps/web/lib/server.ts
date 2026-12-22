import 'server-only';
import type {
  DirectoryFilters,
  ProfessionalDeal,
  ProfessionalFields,
} from './professional-directory';
import type {
  ProfessionalReviewPage,
  PublicProfessionalReview,
} from './professional-reviews';
import type { PublicAgency, PublicTeam } from './professional-team';
import type {
  CommercialLeaseType,
  ListingCard,
  ListingExternalMedia,
  PublicNewBuildFacts,
  PublicRentalTerms,
  SearchDefinition,
  SearchPage,
} from '@raui/types/product';
import { publicOrigin } from './security';
import type { PhotoScene } from './listing-photo-order';
import { cache } from 'react';
import { headers } from 'next/headers';
import { BackendRateLimitError, backendFetch } from './backend';
export const site = publicOrigin(
  process.env.SITE_URL,
  process.env.DEPLOYMENT_ENV === 'production',
);
export async function publicListingManagement(id: string, incoming: Headers) {
  const session = incoming
    .get('cookie')
    ?.match(/(?:^|;\s*)(raui_session=[A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  if (!session || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    return null;
  try {
    const response = await backendFetch(
      '/v1/listings/' + id + '/manage',
      incoming,
      {
        headers: { cookie: session },
      },
    );
    if (response.status !== 204) return null;
    return response.headers.get('X-Raui-Listing-Owner') === 'true'
      ? 'owner'
      : 'manager';
  } catch {
    return null;
  }
}
export type ProfessionalSummary = {
  id: string;
  name: string;
  kind: 'agent' | 'agency';
  imageId?: string | null;
  registeredMonth?: string | null;
  experienceYears?: number | null;
  reviewExcerpt?: string | null;
};
export type ListingProfessional = ProfessionalSummary &
  Pick<
    ProfessionalFields,
    'showRating' | 'rating' | 'reviewCount' | 'writtenReviewCount'
  > & { activeListings?: number };
export type ProfessionalDirectoryEntry = ProfessionalSummary &
  ProfessionalFields & {
    agencies?: PublicAgency[];
    agencyCount?: number;
  };
export type SellerType = 'owner' | 'agent' | 'agency' | 'developer' | 'other';
export async function publicRegistrationCount(): Promise<number | null> {
  try {
    const response = await backendFetch(
      '/v1/auth/community-count',
      await headers(),
    );
    if (!response.ok) return null;
    const { count } = await response.json();
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}
export async function publicRegions(): Promise<
  { code: string; name: string }[]
> {
  try {
    const response = await backendFetch('/v1/regions', await headers());
    if (response.ok) return (await response.json()).items;
  } catch {
    // Keep the rest of the homepage available.
  }
  return [];
}
export async function publicProfessional(
  id: string,
  regionCode?: string,
  page = 1,
  deal: ProfessionalDeal | '' = '',
) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const query = new URLSearchParams({ page: String(page) });
  if (regionCode) query.set('regionCode', regionCode);
  if (deal) query.set('deal', deal);
  const response = await backendFetch(
    '/v1/search/professionals/' + id + '?' + query,
    await headers(),
  );
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) throw new Error('Could not load professional profile');
  return (await response.json()) as ProfessionalSummary &
    ProfessionalFields & {
      regionCodes: string[];
      listingCount: number;
      listingPortfolioCount?: number;
      listingDeals?: ProfessionalDeal[];
      listingPageCount: number;
      listingCountsByRegion: Record<string, number>;
      agencies?: PublicAgency[];
      listings: Pick<
        ListingCard,
        | 'id'
        | 'title'
        | 'price'
        | 'deal_type'
        | 'address'
        | 'attributes'
        | 'media'
      >[];
    };
}
export async function publicProfessionalTeam(
  id: string,
  search: string,
  page: number,
): Promise<PublicTeam | null> {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  try {
    const query = new URLSearchParams({ page: String(page) });
    if (search) query.set('q', search);
    const result = await backendFetch(
      '/v1/search/professionals/' + id + '/team?' + query,
      await headers(),
    );
    if (result.ok) {
      const body = (await result.json()) as PublicTeam | null;
      if (body && Array.isArray(body.items)) return body;
    }
  } catch {
    // Keep the agency profile available if the team cannot be loaded.
  }
  return null;
}
export type ProfessionalReviews =
  ProfessionalReviewPage<PublicProfessionalReview>;
export async function publicProfessionalReviews(
  id: string,
  page: number,
): Promise<ProfessionalReviews | null> {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  try {
    const result = await backendFetch(
      '/v1/search/professionals/' + id + '/reviews?page=' + page,
      await headers(),
    );
    if (result.ok) return (await result.json()) as ProfessionalReviews;
  } catch {
    // Keep the profile and its active listings available if reviews are unavailable.
  }
  return null;
}
export async function publicProfessionals(
  regionCode?: string,
  kind?: 'agent' | 'agency',
  page = 1,
  filters: DirectoryFilters = {},
) {
  try {
    const query = new URLSearchParams();
    if (regionCode) query.set('regionCode', regionCode);
    if (kind) {
      query.set('kind', kind);
      query.set('page', String(page));
      for (const [key, value] of Object.entries(filters)) query.set(key, value);
      if (kind === 'agency') query.delete('agency');
    }
    const response = await backendFetch(
      '/v1/search/professionals?' + query,
      await headers(),
    );
    if (response.ok)
      return (await response.json()) as {
        items: ProfessionalDirectoryEntry[];
        hasMore: boolean;
        counts: { agent: number; agency: number };
        agencyFilter?: { id: string; name: string } | null;
      };
  } catch {
    // Keep the homepage available when the directory is unavailable.
  }
  return null;
}
export async function publicRegionCounts(): Promise<Record<string, number>> {
  try {
    const response = await backendFetch(
      '/v1/search/region-counts',
      await headers(),
    );
    if (response.ok) {
      const { items } = (await response.json()) as {
        items: { code: string; count: number }[];
      };
      return Object.fromEntries(items.map(({ code, count }) => [code, count]));
    }
  } catch {
    // Keep regional links available if the counts are unavailable.
  }
  return {};
}
export async function recentListings(regionCode?: string) {
  try {
    const response = await backendFetch(
      regionCode
        ? '/v1/search/recent?' + new URLSearchParams({ regionCode })
        : '/v1/search/recent',
      await headers(),
    );
    if (response.ok)
      return (await response.json()) as {
        showcase?: ListingCard[];
        items: (Pick<
          ListingCard,
          | 'id'
          | 'title'
          | 'price'
          | 'deal_type'
          | 'category'
          | 'seller_type'
          | 'availabilityConfirmedAt'
          | 'rentalTerms'
          | 'moveInAmount'
          | 'noCommission'
          | 'locality'
          | 'latitude'
          | 'longitude'
          | 'address'
          | 'attributes'
          | 'media'
          | 'overview'
        > & {
          summary: string;
          metrics?: import('@raui/types/product').ListingMetrics;
          contact?: { callsAllowed: boolean; messagesAllowed: boolean };
        })[];
      };
  } catch {
    // The homepage search remains available when the feed is unavailable.
  }
  return null;
}
export async function publicPromotionTariffs() {
  try {
    const response = await backendFetch(
      '/v1/commerce/bonus-tariffs',
      await headers(),
    );
    if (response.ok) {
      return (await response.json()) as {
        offers: import('./promotion-tariffs').PromotionOffer[];
        starterBalance: number;
      };
    }
  } catch {
    // The guide remains available if the tariff API is temporarily unavailable.
  }
  return null;
}
export async function searchCatalog(
  definition: SearchDefinition,
  reportRateLimit = false,
  signal?: AbortSignal,
): Promise<SearchPage | null> {
  try {
    const response = await backendFetch('/v1/search', await headers(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(definition),
      ...(signal && { signal }),
    });
    if (reportRateLimit && response.status === 429)
      throw new BackendRateLimitError(response);
    if (!response.ok) return null;
    const page = (await response.json()) as SearchPage | null;
    return page && Array.isArray(page.items) ? page : null;
  } catch (error) {
    if (error instanceof BackendRateLimitError) throw error;
    return null;
  }
}
export interface Detail {
  bonusHighlightUntil?: string | null;
  metrics?: import('@raui/types/product').ListingMetrics;
  saleTerms?: import('@raui/types/product').PublicSaleTerms;
  clientCommission?: { type: 'fixed' | 'percent'; amount: number };
  partnerCommission?: import('@raui/types/product').PartnerCommission;
  externalMedia?: ListingExternalMedia;
  contactName?: string;
  id: string;
  title: string;
  description: string;
  price: string;
  dealType: NonNullable<SearchDefinition['dealType']>;
  contact?: { messagesAllowed: boolean; phones: string[] };
  houseOffer?: 'whole' | 'part';
  commercialLeaseType?: CommercialLeaseType;
  newBuild?: PublicNewBuildFacts;
  rentalTerms?: PublicRentalTerms;
  professionals?: ListingProfessional[];
  sellerType?: SellerType;
  version?: number;
  availabilityConfirmedAt?: string;
  property: {
    category_code: string;
    region_code?: string | null;
    district?: string | null;
    attributes: Record<string, unknown>;
    formatted: string;
    locality: string;
    longitude: number;
    latitude: number;
  };
  media: {
    id: string;
    kind: 'photo' | 'floor_plan';
    scene?: PhotoScene | null;
    variants: Record<string, { url: string; width: number; height: number }>;
  }[];
}
export const detail = cache(
  async (id: string): Promise<Detail | null | 'unavailable'> => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const incoming = await headers();
    const signal = AbortSignal.timeout(10000);
    try {
      const response = await backendFetch(
        '/v1/listings/' + id + '/public',
        incoming,
        { cache: 'no-store', signal },
      );
      if (response.status === 404) return null;
      if (response.status === 429) throw new BackendRateLimitError(response);
      if (response.status >= 500) return 'unavailable';
      if (!response.ok) throw new Error('Listing unavailable');
      const listing = (await response.json()) as Detail | null;
      return listing ?? 'unavailable';
    } catch (error) {
      // Fetch can also fail while reading a response body.
      if (
        signal.aborted ||
        error instanceof TypeError ||
        error instanceof SyntaxError ||
        (error instanceof DOMException && error.name === 'TimeoutError')
      )
        return 'unavailable';
      throw error;
    }
  },
);
