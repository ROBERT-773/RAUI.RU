import {
  commercialInfrastructureLabels,
  isCommercialInfrastructureCode,
  type CommercialInfrastructureCode,
} from '@raui/types/product';

export const commercialInfrastructureOptions = Object.keys(
  commercialInfrastructureLabels,
).filter(isCommercialInfrastructureCode);

export function readCommercialInfrastructure(
  value: unknown,
): CommercialInfrastructureCode[] | undefined {
  if (!Array.isArray(value)) return;
  const selected = new Set<unknown>(value);
  const choices = commercialInfrastructureOptions.filter((code) =>
    selected.has(code),
  );
  return choices.length ? choices : undefined;
}
