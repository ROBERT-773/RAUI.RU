import type { SearchDefinition } from '@raui/types/product';

export const apartmentSaleGroup = 'apartments_for_sale' as const;
export const apartmentSaleGroupLabel = 'Квартиры: новостройки и вторичка';

export function normalizeSearchCategory(
  definition: SearchDefinition,
): SearchDefinition {
  if (
    definition.categoryGroup === undefined ||
    (definition.categoryGroup === apartmentSaleGroup &&
      definition.dealType === 'sale' &&
      definition.category === undefined)
  )
    return definition;

  const next = { ...definition };
  delete next.categoryGroup;
  return next;
}
