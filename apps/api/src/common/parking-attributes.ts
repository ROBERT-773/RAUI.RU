import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
import {
  parkingFacilityTypes,
  parkingStatuses,
  parkingUnitTypes,
} from '@raui/types/product';

export const parkingEnumSchemas = {
  parking_unit_type: z.enum(parkingUnitTypes),
  parking_facility_type: z.enum(parkingFacilityTypes),
  parking_status: z.enum(parkingStatuses),
};

const parkingAttributeSchemas = {
  ...parkingEnumSchemas,
  fire_suppression: z.boolean(),
};

export function isParkingEnumAttribute(
  code: string,
): code is keyof typeof parkingEnumSchemas {
  return Object.hasOwn(parkingEnumSchemas, code);
}

export function validateParkingAttributes(
  category: string | undefined,
  attributes: Record<string, unknown>,
) {
  for (const [code, schema] of Object.entries(parkingAttributeSchemas)) {
    if (
      Object.hasOwn(attributes, code) &&
      (category !== 'parking' || !schema.safeParse(attributes[code]).success)
    )
      throw new BadRequestException(`Invalid attribute: ${code}`);
  }
}
