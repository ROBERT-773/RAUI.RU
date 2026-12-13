import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
import { apartmentAccessibilityCategories } from '@raui/types/product';

const apartmentCategories = new Set<string>(apartmentAccessibilityCategories);
const entranceWidths = ['cm_65_69', 'cm_70_79', 'cm_80_plus'] as const;
const indoorWidths = ['cm_62_64', ...entranceWidths] as const;

export const accessibilityAttributeSchemas = {
  accessible_building_entrance: z.boolean(),
  accessible_unit_entrance: z.boolean(),
  accessible_elevator_90cm: z.boolean(),
  accessibility_lift_platform: z.boolean(),
  entrance_door_width: z.enum(entranceWidths),
  bathroom_door_width: z.enum(indoorWidths),
  interior_door_width: z.enum(indoorWidths),
};

function accessibilityAttributeSchema(code: string) {
  return Object.hasOwn(accessibilityAttributeSchemas, code)
    ? accessibilityAttributeSchemas[
        code as keyof typeof accessibilityAttributeSchemas
      ]
    : undefined;
}

export function validAccessibilityAttribute(
  code: string,
  value: unknown,
  category?: string,
) {
  const schema = accessibilityAttributeSchema(code);
  return (
    !schema ||
    (category !== undefined &&
      apartmentCategories.has(category) &&
      schema.safeParse(value).success)
  );
}

export function validateAccessibilityAttributes(
  category: string,
  attributes: Record<string, unknown>,
) {
  for (const [code, value] of Object.entries(attributes))
    if (!validAccessibilityAttribute(code, value, category))
      throw new BadRequestException(`Invalid accessibility attribute: ${code}`);
}

export function publicAccessibilityAttributes(
  attributes: Record<string, unknown>,
  category: string,
) {
  return Object.fromEntries(
    Object.entries(attributes).filter(([code, value]) =>
      validAccessibilityAttribute(code, value, category),
    ),
  );
}
