import { z } from 'zod';

export const countryHouseCategories = ['house', 'townhouse'] as const;
export const countryGasCategories = [
  ...countryHouseCategories,
  'land',
] as const;
export const availableCountryGasSources = [
  'connected',
  'connection_possible',
  'gasholder',
] as const;

export const countryBedroomCount = z.number().int().positive();
export const countryHouseAttributeSchemas = {
  country_house_material: z.enum([
    'brick',
    'wood',
    'monolithic',
    'panel',
    'frame',
    'aerated_concrete',
    'gas_silicate',
    'foam_concrete',
  ]),
  country_heating_type: z.enum([
    'central_gas',
    'coal',
    'stove',
    'fireplace',
    'electric',
    'autonomous_gas',
    'diesel',
    'solid_fuel_boiler',
    'none',
  ]),
  country_bedroom_count: countryBedroomCount,
  country_indoor_bathroom: z.boolean(),
  garage_on_site: z.boolean(),
};

export const countryGasSource = z.enum([
  'connected',
  'connection_possible',
  'gasholder',
  'none',
]);

export const countryAttributeSchemas = {
  ...countryHouseAttributeSchemas,
  country_gas_source: countryGasSource,
};

type CountryAttribute = keyof typeof countryAttributeSchemas;

export function validCountryPropertyAttribute(
  code: string,
  value: unknown,
  category?: string,
): boolean {
  if (!Object.hasOwn(countryAttributeSchemas, code)) return true;
  const categories =
    code === 'country_gas_source'
      ? countryGasCategories
      : countryHouseCategories;
  return (
    categories.some((candidate) => candidate === category) &&
    countryAttributeSchemas[code as CountryAttribute].safeParse(value).success
  );
}
