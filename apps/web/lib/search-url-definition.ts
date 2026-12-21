import {
  accessibilitySearchCodes,
  supportsAccessibilitySearch,
  supportsCommercialLeaseType,
  supportsHouseOffer,
  supportsRentalBudgetSearch,
  type SearchDefinition,
} from '@raui/types/product';
import { readCommercialLeaseTypes, readHouseOffer } from './labels';
import stationNames from './metro-url-stations-v1.json';
import { normalizeSearchCategory } from './search-category';
import {
  readLongRentDuration,
  supportsGuestTerms,
  supportsLongRentDurationFilter,
} from './rental-facts';
import {
  annualCommercialRentRange,
  guestSearchAttributes,
  isSearchEnumAttribute,
  roomSearchAttributes,
  searchEnumValue,
  supportsAnnualCommercialRent,
  supportsCommercialOfficeSearchAttribute,
  supportsCountryGasSearch,
  supportsCountrySearchAttribute,
  supportsParkingSearchAttribute,
  supportsRoomSearchAttribute,
  validMoveInBudget,
} from './search-filter-capabilities';
import { normalizeNewBuildFilters } from './new-build-facts';
import { readSearchGeoAreas } from './search-geo-definition';
import { readCommercialInfrastructure } from './commercial-infrastructure';

// IDs are positions in this immutable v1 dictionary. New catalogue names travel as literals.
const ids = new Map(stationNames.map((name, id) => [name, id]));

export function normalizeSearchDefinition(
  definition: SearchDefinition,
): SearchDefinition {
  let normalized = normalizeNewBuildFilters(
    normalizeSearchCategory(definition),
  );
  const geoAreas = readSearchGeoAreas(normalized.geoAreas);
  if (geoAreas) normalized = { ...normalized, geoAreas };
  if (normalized.commercialInfrastructure !== undefined) {
    const infrastructure =
      normalized.category === 'commercial'
        ? readCommercialInfrastructure(normalized.commercialInfrastructure)
        : undefined;
    normalized = { ...normalized };
    if (infrastructure) normalized.commercialInfrastructure = infrastructure;
    else delete normalized.commercialInfrastructure;
  }
  if (normalized.commercialLeaseTypes !== undefined) {
    const leaseTypes = supportsCommercialLeaseType(
      normalized.dealType,
      normalized.category,
    )
      ? readCommercialLeaseTypes(normalized.commercialLeaseTypes)
      : undefined;
    normalized = { ...normalized };
    if (leaseTypes) normalized.commercialLeaseTypes = leaseTypes;
    else delete normalized.commercialLeaseTypes;
  }
  if (normalized.commercialRentPricePerM2Year !== undefined) {
    const annualRent = supportsAnnualCommercialRent(
      normalized.dealType,
      normalized.category,
    )
      ? annualCommercialRentRange(normalized.commercialRentPricePerM2Year)
      : undefined;
    normalized = { ...normalized };
    if (annualRent) normalized.commercialRentPricePerM2Year = annualRent;
    else delete normalized.commercialRentPricePerM2Year;
  }
  if (
    normalized.countryGasAvailable !== undefined &&
    (normalized.countryGasAvailable !== true ||
      !supportsCountryGasSearch(normalized.category))
  ) {
    normalized = { ...normalized };
    delete normalized.countryGasAvailable;
  }
  if (
    normalized.houseOffer !== undefined &&
    (!supportsHouseOffer(normalized.dealType, normalized.category) ||
      !readHouseOffer(normalized.houseOffer))
  ) {
    normalized = { ...normalized };
    delete normalized.houseOffer;
  }
  if (
    normalized.longRentDuration !== undefined &&
    (!supportsLongRentDurationFilter(
      normalized.dealType,
      normalized.category,
    ) ||
      !readLongRentDuration(normalized.longRentDuration))
  ) {
    normalized = { ...normalized };
    delete normalized.longRentDuration;
  }

  const { attributes: filters, category, dealType } = normalized;
  const residentialRent = supportsRentalBudgetSearch(
    dealType,
    category,
    normalized.categoryGroup,
  );
  if (
    normalized.moveInMax !== undefined &&
    (!residentialRent || !validMoveInBudget(normalized.moveInMax))
  ) {
    normalized = { ...normalized };
    delete normalized.moveInMax;
  }
  if (
    normalized.noCommission !== undefined &&
    (!residentialRent || normalized.noCommission !== true)
  ) {
    normalized = { ...normalized };
    delete normalized.noCommission;
  }
  const incompatible = [
    ...(normalized.noCommission && filters?.rent_commission !== undefined
      ? ['rent_commission']
      : []),
    ...accessibilitySearchCodes.filter(
      (code) =>
        filters?.[code] !== true ||
        !supportsAccessibilitySearch(category, normalized.categoryGroup),
    ),
    ...roomSearchAttributes.filter(
      (code) => !supportsRoomSearchAttribute(code, category, dealType),
    ),
    ...Object.keys(filters ?? {}).filter(
      (code) =>
        !supportsCommercialOfficeSearchAttribute(code, category) ||
        !supportsCountrySearchAttribute(code, category) ||
        !supportsParkingSearchAttribute(code, category),
    ),
    ...(!supportsGuestTerms(category)
      ? guestSearchAttributes
      : dealType !== 'short_rent'
        ? ['guest_capacity']
        : []),
  ].filter((code) => filters?.[code] !== undefined);
  const enumAttributes = Object.keys(filters ?? {}).filter(
    (code) => isSearchEnumAttribute(code) && !incompatible.includes(code),
  );
  if (!incompatible.length && !enumAttributes.length) return normalized;
  const attributes = { ...normalized.attributes };
  for (const code of incompatible) delete attributes[code];
  for (const code of enumAttributes) {
    const selected = searchEnumValue(code, attributes[code]);
    if (selected) attributes[code] = selected;
    else delete attributes[code];
  }
  return { ...normalized, attributes };
}

export function encodeSearchDefinition(definition: SearchDefinition): string {
  const normalized = normalizeSearchDefinition(definition);
  const { metroStations, ...rest } = normalized;
  if (!Array.isArray(metroStations) || metroStations.length < 8)
    return JSON.stringify(normalized);
  return JSON.stringify({
    ...rest,
    metroV1: metroStations.map((name) => ids.get(name) ?? name),
  });
}

export function decodeSearchDefinition(
  text: string,
): SearchDefinition | undefined {
  if (text.length > 16000) return;
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (!Object.hasOwn(value, 'metroV1'))
      return normalizeSearchDefinition(value);
    const { metroV1, ...definition } = value;
    if (!Array.isArray(metroV1) || !metroV1.length || metroV1.length > 300)
      return;
    const names: string[] = [];
    for (const code of metroV1) {
      const name =
        typeof code === 'number' && Number.isInteger(code)
          ? stationNames[code]
          : code;
      if (typeof name !== 'string' || !name.trim() || name.length > 150) return;
      names.push(name);
    }
    return normalizeSearchDefinition({ ...definition, metroStations: names });
  } catch {
    return;
  }
}
