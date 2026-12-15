import {
  cleanListingTerms,
  isShortRentTime,
  isVacantFrom,
  shortRentTimeKeys,
} from '@raui/types/product';
import type {
  AccountListingDraft,
  ListingForm,
} from '../components/listing-form-drafts';
import { api, ApiError } from './client';

type SourceListing = {
  id: string;
  seller_id: string;
  property_id: string;
  organization_id: string | null;
  deal_type: string;
  title: string;
  price: string | number | null;
  terms?: Record<string, unknown>;
};

type SourceProperty = {
  id: string;
  organization_id: string | null;
  category_code: string;
  attributes: Record<string, unknown>;
  address?: {
    formatted: string;
    locality: string;
    longitude: number | null;
    latitude: number | null;
    regionCode?: string | null;
  };
};

const dealTermFields = [
  'availableFrom',
  'availableUntil',
  'childrenPolicy',
  'commercialLeaseType',
  'commission',
  'commissionFixed',
  'commissionMode',
  'commissionPayer',
  'deposit',
  'guestCapacity',
  'houseOffer',
  'longRentDuration',
  'minimumNights',
  'minorOwners',
  'negotiable',
  'partnerCommissionAmount',
  'partnerCommissionType',
  'petsPolicy',
  'prepayment',
  'rentalPartnerBonusPercent',
  'saleType',
  'smokingPolicy',
  'utilitiesByMeter',
  'utilitiesFullBill',
  'utilitiesIncluded',
] as const;

function isFormValue(value: unknown): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function makeDraftForm(
  listing: SourceListing,
  property: SourceProperty,
): ListingForm {
  const attributes: ListingForm['attributes'] = {};
  for (const [field, value] of Object.entries(property.attributes)) {
    if (isFormValue(value)) attributes[field] = String(value);
  }
  const terms: ListingForm['terms'] = {};
  if (isVacantFrom(listing.terms?.vacantFrom))
    terms.vacantFrom = listing.terms.vacantFrom;
  for (const field of dealTermFields) {
    const value = listing.terms?.[field];
    if (isFormValue(value)) terms[field] = value;
  }
  for (const field of shortRentTimeKeys) {
    const time = listing.terms?.[field];
    if (isShortRentTime(time)) terms[field] = time;
  }
  const address = property.address;

  return {
    step: 0,
    category: property.category_code,
    deal: listing.deal_type,
    region: address?.regionCode ?? '',
    organizationId: property.organization_id ?? '',
    locality: address?.locality ?? '',
    address: address?.formatted ?? '',
    longitude: String(address?.longitude ?? ''),
    latitude: String(address?.latitude ?? ''),
    attributes,
    title: listing.title,
    price: String(listing.price ?? ''),
    terms: cleanListingTerms(listing.deal_type, property.category_code, terms),
  };
}

// Keep one fresh draft ID per click and reuse it for ambiguous retries.
// The existing version-zero save rejects overwrites and replays the same form.
export async function duplicateListingDraft({
  listingId,
  accountUserId,
  draftId,
}: {
  listingId: string;
  accountUserId: string;
  draftId: string;
}): Promise<AccountListingDraft> {
  const listing = await api<SourceListing>(
    'v1/listings/' + encodeURIComponent(listingId),
  );
  if (listing.id !== listingId || listing.seller_id !== accountUserId) {
    throw new ApiError('Можно копировать только свои объявления.', 403);
  }
  const property = await api<SourceProperty>(
    'v1/properties/' + encodeURIComponent(listing.property_id),
  );
  if (
    property.id !== listing.property_id ||
    property.organization_id !== listing.organization_id
  ) {
    throw new ApiError('Не удалось подтвердить объект объявления.', 409);
  }

  return api<AccountListingDraft>(
    'v1/account/listing-drafts/' + encodeURIComponent(draftId),
    'PUT',
    { version: 0, accountUserId, form: makeDraftForm(listing, property) },
    { requireSession: true },
  );
}
