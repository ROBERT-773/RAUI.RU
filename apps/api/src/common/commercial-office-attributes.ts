import { z } from 'zod';
import {
  commercialInfrastructureLabels,
  isCommercialInfrastructureCode,
  type CommercialInfrastructureCode,
} from '@raui/types/product';

export const commercialInfrastructureCode = z.enum(
  Object.keys(commercialInfrastructureLabels) as CommercialInfrastructureCode[],
);

export const commercialOfficeEnumSchemas = {
  commercial_building_use: z.enum([
    'business_center',
    'office_building',
    'administrative_building',
    'mixed_use',
    'flexible_use',
    'residential_building',
    'mansion',
    'warehouse',
    'shopping_center',
    'standalone',
    'street_retail',
  ]),
  commercial_access: z.enum(['open', 'passes']),
};

export const commercialOfficeAttributeSchemas = {
  ...commercialOfficeEnumSchemas,
  commercial_has_parking: z.boolean(),
};

export function validCommercialOfficeAttribute(
  code: string,
  value: unknown,
  category?: string,
): boolean {
  if (isCommercialInfrastructureCode(code))
    return category === 'commercial' && typeof value === 'boolean';
  if (!Object.hasOwn(commercialOfficeAttributeSchemas, code)) return true;
  return (
    category === 'commercial' &&
    commercialOfficeAttributeSchemas[
      code as keyof typeof commercialOfficeAttributeSchemas
    ].safeParse(value).success
  );
}
