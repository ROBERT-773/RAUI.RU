import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  Injectable,
  Module,
  BadRequestException,
} from '@nestjs/common';
import { z } from 'zod';
import { offeredRoomsIssue } from '@raui/types/product';
import {
  AdminOnly,
  Actor,
  CurrentActor,
  Public,
  parse,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import { Audit } from '../audit/audit';
import { validCountryPropertyAttribute } from '../../common/country-property-attributes';
import { validCommercialOfficeAttribute } from '../../common/commercial-office-attributes';
import { validAccessibilityAttribute } from '../../common/accessibility-attributes';
import { validateParkingAttributes } from '../../common/parking-attributes';
import { validateRoomAttributes } from '../../common/room-attributes';
import { validateNewBuildAttributes } from '../../common/new-build-facts';
export const codeSchema = z.string().regex(/^[a-z][a-z0-9_]{0,49}$/);
export interface Attribute {
  code: string;
  kind: 'string' | 'number' | 'boolean' | 'enum';
  required: boolean;
  options: string[];
}

const roomDetails = z
  .array(
    z.strictObject({
      area: z.number().positive().max(1000).optional(),
      layout: z.enum(['isolated', 'passage']).optional(),
    }),
  )
  .max(40);

export function readRoomDetails(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 2000) return;
  try {
    const result = roomDetails.safeParse(JSON.parse(raw));
    if (result.success) return result.data;
  } catch {
    return;
  }
}

function roomDetailsValid(raw: string, area: unknown, rooms: unknown) {
  const details = readRoomDetails(raw);
  return (
    details &&
    (typeof rooms !== 'number' || details.length <= rooms) &&
    (typeof area !== 'number' ||
      details.reduce((sum, room) => sum + (room.area ?? 0), 0) <= area + 0.01)
  );
}

const outdoorAreas = [
  ['balcony_count', 'balcony'],
  ['loggia_count', 'loggia'],
] as const;
const balconyCountCategories = new Set(['apartment', 'secondary', 'new_build']);

function isOutdoorAreaCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function withBalconyPresence<T>(
  category: string,
  attributes: Record<string, T>,
  previous: Record<string, unknown> = {},
): Record<string, T | boolean> {
  const updated: Record<string, T | boolean> = { ...attributes };
  for (const [count, presence] of outdoorAreas) {
    if (Object.hasOwn(attributes, count)) {
      if (!balconyCountCategories.has(category))
        throw new BadRequestException(`Unknown attribute: ${count}`);
      const value = attributes[count];
      if (!isOutdoorAreaCount(value))
        throw new BadRequestException(`Invalid attribute: ${count}`);
      updated[presence] = value > 0;
    } else {
      const oldCount = previous[count];
      if (
        isOutdoorAreaCount(oldCount) &&
        previous[presence] === oldCount > 0 &&
        updated[presence] === previous[presence]
      ) {
        // A full attributes update can carry back the flag derived from the removed count.
        delete updated[presence];
      }
    }
  }
  return updated;
}

export function validateAttributes(
  definitions: Attribute[],
  values: Record<string, unknown>,
  complete = false,
  category?: string,
) {
  for (const code of Object.keys(values)) {
    const definition = definitions.find((d) => d.code === code);
    if (!definition)
      throw new BadRequestException(`Unknown attribute: ${code}`);
    const value = values[code];
    const valid =
      definition.kind === 'enum'
        ? typeof value === 'string' && definition.options.includes(value)
        : typeof value === definition.kind;
    if (
      !valid ||
      !validCountryPropertyAttribute(code, value, category) ||
      !validCommercialOfficeAttribute(code, value, category) ||
      !validAccessibilityAttribute(code, value, category) ||
      (outdoorAreas.some(([count]) => count === code) &&
        !isOutdoorAreaCount(value)) ||
      (typeof value === 'number' &&
        (!Number.isFinite(value) ||
          (['area', 'land_area'].includes(code) && value <= 0) ||
          (/^metro_[34]_(walk|transit)_minutes$/.test(code) &&
            (!Number.isSafeInteger(value) || value <= 0)))) ||
      (typeof value === 'string' && value.length > 2000)
    )
      throw new BadRequestException(`Invalid attribute: ${code}`);
  }
  const { floor, floors, area, kitchen_area: kitchen } = values;
  const bathroom = values.bathroom_area;
  if (
    typeof bathroom === 'number' &&
    (bathroom < 0 || (typeof area === 'number' && bathroom > area))
  )
    throw new BadRequestException('Invalid attribute: bathroom_area');
  validateRoomAttributes(category, values);
  validateNewBuildAttributes(category, values);
  validateParkingAttributes(category, values);
  if (
    typeof values.room_details === 'string' &&
    values.room_details !== '' &&
    (!roomDetailsValid(
      values.room_details,
      area,
      category === 'room' ? (values.rooms_in_apartment ?? 1) : values.rooms,
    ) ||
      (category === 'room' && offeredRoomsIssue(values)))
  )
    throw new BadRequestException('Invalid attribute: room_details');
  if (
    (category !== 'commercial' ||
      definitions.some(
        ({ code, required }) => code === 'kitchen_area' && required,
      )) &&
    typeof kitchen === 'number' &&
    (kitchen < 0 || (typeof area === 'number' && kitchen > area))
  )
    throw new BadRequestException('Invalid attribute: kitchen_area');
  const land =
    category === 'land' ||
    (category === 'commercial' &&
      values.commercial_property_type === 'Коммерческая земля');
  if (
    (!land ||
      ['floor', 'floors'].every((key) =>
        definitions.some(({ code, required }) => code === key && required),
      )) &&
    typeof floor === 'number' &&
    typeof floors === 'number' &&
    floor > floors
  )
    throw new BadRequestException('Floor exceeds building floor count');
  if (complete)
    for (const { code, required } of definitions) {
      const value = values[code];
      if (
        required &&
        (!Object.hasOwn(values, code) ||
          (typeof value === 'string' && value.trim() === ''))
      )
        throw new BadRequestException(`Required attribute: ${code}`);
    }
}
@Injectable()
export class Catalog {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
  ) {}
  async definitions(category: string, sql: Sql = this.db.pool) {
    const [row] = await this.db.rows(
      'SELECT code FROM categories WHERE code=$1 AND active',
      [category],
      sql,
    );
    if (!row) throw new BadRequestException('Inactive or unknown category');
    return this.db.rows<Attribute>(
      'SELECT * FROM attribute_definitions WHERE category_code=$1 ORDER BY code',
      [category],
      sql,
    );
  }
  async list() {
    return this.db.rows('SELECT * FROM categories WHERE active ORDER BY code');
  }
  async configure(actor: Actor, category: string, body: unknown) {
    const input = parse(
      z
        .object({
          code: codeSchema,
          name: z.string().min(1).max(100),
          kind: z.enum(['string', 'number', 'boolean', 'enum']),
          required: z.boolean(),
          options: z.array(z.string().max(100)).max(100).default([]),
        })
        .strict(),
      body,
    );
    if (input.kind === 'enum' && input.options.length === 0)
      throw new BadRequestException('Enum options required');
    return this.db.transaction(async (sql) => {
      await sql.query(
        'INSERT INTO attribute_definitions(category_code,code,name,kind,required,options) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(category_code,code) DO UPDATE SET name=$3,kind=$4,required=$5,options=$6',
        [
          category,
          input.code,
          input.name,
          input.kind,
          input.required,
          JSON.stringify(input.options),
        ],
      );
      await this.audit.record(
        sql,
        actor.id,
        'catalog.attribute.configured',
        'category',
        category,
        input,
      );
      return input;
    });
  }
}
@Controller('v1/categories')
export class CatalogController {
  constructor(private readonly catalog: Catalog) {}
  @Public() @Get() list() {
    return this.catalog.list();
  }
  @Public() @Get(':code/attributes') definitions(@Param('code') code: string) {
    return this.catalog.definitions(parse(codeSchema, code));
  }
  @AdminOnly() @Put(':code/attributes') configure(
    @CurrentActor() actor: Actor,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return this.catalog.configure(actor, parse(codeSchema, code), body);
  }
}
@Module({
  controllers: [CatalogController],
  providers: [Catalog],
  exports: [Catalog],
})
export class CatalogModule {}
