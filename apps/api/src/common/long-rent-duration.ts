import { BadRequestException } from '@nestjs/common';
import {
  longRentDurations,
  supportsLongRentDuration,
} from '@raui/types/product';
import { z } from 'zod';

export const longRentDurationSchema = z.enum(longRentDurations);
export const optionalLongRentDuration = longRentDurationSchema.optional();

export const longRentDurationTermsOpenApi = {
  properties: {
    longRentDuration: {
      type: 'string',
      enum: [...longRentDurations],
      description:
        'Optional for residential long-term rent. Omit from replacement terms to clear.',
    },
  },
};

export function hasLongRentDurationScope(
  deal: string | undefined,
  category?: string | null,
) {
  return deal === 'long_rent' && supportsLongRentDuration(category);
}

export function requireLongRentDurationScope(
  duration: unknown,
  deal: string | undefined,
  category?: string | null,
) {
  if (duration !== undefined && !hasLongRentDurationScope(deal, category))
    throw new BadRequestException(
      'Rental duration applies to residential long-term rentals',
    );
}
