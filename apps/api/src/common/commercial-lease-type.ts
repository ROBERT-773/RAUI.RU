import { BadRequestException } from '@nestjs/common';
import {
  commercialLeaseTypes,
  supportsCommercialLeaseType,
} from '@raui/types/product';
import { z } from 'zod';

export const commercialLeaseTypeSchema = z.enum(commercialLeaseTypes);
export const optionalCommercialLeaseType = commercialLeaseTypeSchema.optional();

export const commercialLeaseTypeOpenApi = {
  type: 'string' as const,
  enum: [...commercialLeaseTypes],
  description: 'Optional declared lease type for long-term commercial rentals.',
};

export function readCommercialLeaseType(
  value: unknown,
  dealType?: string,
  category?: string | null,
) {
  return supportsCommercialLeaseType(dealType, category)
    ? commercialLeaseTypeSchema.safeParse(value).data
    : undefined;
}

export function requireCommercialLeaseType(
  value: unknown,
  dealType?: string,
  category?: string | null,
) {
  if (
    value !== undefined &&
    !readCommercialLeaseType(value, dealType, category)
  )
    throw new BadRequestException(
      'Lease type applies to long-term commercial rentals and must be direct or sublease',
    );
}
