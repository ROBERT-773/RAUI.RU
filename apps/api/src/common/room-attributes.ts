import { BadRequestException } from '@nestjs/common';
import {
  roomAttributeCodes,
  type RoomAttributeCode,
} from '@raui/types/product';
import { z } from 'zod';

const roomCount = z.number().int().positive();
export const roomAttributeSchemas = {
  rooms_in_apartment: roomCount,
  rooms_for_rent: roomCount,
  room_area: z.number().positive(),
};

export const roomAttributesOpenApi = {
  properties: {
    rooms_in_apartment: { type: 'integer', minimum: 1 },
    rooms_for_rent: {
      type: 'integer',
      minimum: 1,
      description: 'Number offered in a long-term room rental.',
    },
    room_area: {
      type: 'number',
      minimum: 0,
      exclusiveMinimum: true,
      description:
        'Explicit room area in square metres, separate from total area.',
    },
  },
};

export function isRoomAttribute(code: string): code is RoomAttributeCode {
  return Object.hasOwn(roomAttributeSchemas, code);
}

export function validateRoomAttributes(
  category: string | undefined,
  attributes: Record<string, unknown>,
) {
  for (const code of roomAttributeCodes) {
    const value = attributes[code];
    if (
      value !== undefined &&
      (category !== 'room' ||
        !roomAttributeSchemas[code].safeParse(value).success)
    )
      throw new BadRequestException(`Invalid attribute: ${code}`);
  }
  const { rooms_in_apartment: total, rooms_for_rent: offered } = attributes;
  if (
    typeof total === 'number' &&
    typeof offered === 'number' &&
    offered > total
  )
    throw new BadRequestException('Rooms for rent exceed rooms in apartment');
}

export function validateManualRoomArea(
  category: string,
  attributes: Record<string, unknown>,
  previous?: Record<string, unknown>,
) {
  const { area, room_area: roomArea } = attributes;
  if (
    category === 'room' &&
    typeof area === 'number' &&
    typeof roomArea === 'number' &&
    (!previous || area !== previous.area) &&
    roomArea > area
  )
    throw new BadRequestException('Room area exceeds total area');
}

export function validateOfferedRoomCount(
  offered: unknown,
  deal: string,
  previous?: unknown,
) {
  if (offered !== undefined && offered !== previous && deal !== 'long_rent')
    throw new BadRequestException('Rooms for rent apply to long-term rentals');
}

export function publicRoomAttributes(
  attributes: Record<string, unknown>,
  category: string,
  deal: string,
): Record<string, unknown> {
  if (!roomAttributeCodes.some((code) => Object.hasOwn(attributes, code)))
    return attributes;
  const visible = { ...attributes };
  for (const code of roomAttributeCodes) {
    if (
      category !== 'room' ||
      (code === 'rooms_for_rent' && deal !== 'long_rent') ||
      !roomAttributeSchemas[code].safeParse(attributes[code]).success
    )
      delete visible[code];
  }
  return visible;
}
