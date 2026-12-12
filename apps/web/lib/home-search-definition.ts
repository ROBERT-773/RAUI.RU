import type { SearchDefinition } from '@raui/types/product';
import type { HomeSearchChoice } from '../components/home-search-autocomplete';
import { apartmentSaleGroup } from './search-category';

export function homeSearchDefinition({
  choice,
  deal,
  category,
  regionCode,
  allowComplex,
}: {
  choice?: HomeSearchChoice | undefined;
  deal: NonNullable<SearchDefinition['dealType']>;
  category: string;
  regionCode?: string | undefined;
  allowComplex: boolean;
}): SearchDefinition | undefined {
  if (
    !choice ||
    (regionCode && choice.regionCode && regionCode !== choice.regionCode) ||
    (choice.kind === 'complex' && !allowComplex)
  )
    return undefined;

  const definition: SearchDefinition = { dealType: deal, limit: 20 };
  if (category === apartmentSaleGroup) definition.categoryGroup = category;
  else if (category) definition.category = category;

  if (choice.kind === 'district')
    return {
      ...definition,
      geoAreas: [
        {
          regionCode: choice.regionCode,
          districts: [{ locality: choice.locality, district: choice.label }],
        },
      ],
    };

  const region = regionCode ?? choice.regionCode;
  if (region) definition.regionCode = region;
  return choice.kind === 'metro'
    ? { ...definition, metroStations: [choice.label] }
    : { ...definition, complexId: choice.id };
}
