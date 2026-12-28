import {
  PublicationQuotas,
  PublicationQuotaModule,
} from '../listings/publication-quota';
import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Headers,
  Injectable,
  Module,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  commercialListingTypes,
  manualListingDefinition,
  usesFlatMeasurements,
} from '@raui/types/product';
import { requireManualAttributes } from '../../common/manual-listing';
import {
  Actor,
  CurrentActor,
  Idempotency,
  parse,
  listingSeller,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import { Audit } from '../audit/audit';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import {
  Catalog,
  CatalogModule,
  codeSchema,
  validateAttributes,
  withBalconyPresence,
} from '../catalog/catalog';
import {
  Geo,
  GeoModule,
  listingAddressSchema,
  sameHouseAddress,
  type PublishedEditAddress,
} from '../geo/geo';
import { hasPrivateUnit } from '../geo/offline-addresses';
import { isDeepStrictEqual } from 'node:util';
import { accessibilityAttributeSchemas } from '../../common/accessibility-attributes';
import { countryAttributeSchemas } from '../../common/country-property-attributes';
import { commercialOfficeAttributeSchemas } from '../../common/commercial-office-attributes';
import {
  roomAttributesOpenApi,
  validateManualRoomArea,
  validateOfferedRoomCount,
} from '../../common/room-attributes';
import {
  newBuildSaleContractSchema,
  validateNewBuildSaleContract,
} from '../../common/new-build-facts';
export const propertyAttributesSchema = z
  .record(
    z.string().max(50),
    z.union([z.string().max(2000), z.number(), z.boolean()]),
  )
  .meta({
    properties: {
      ...roomAttributesOpenApi.properties,
      commercial_property_type: {
        type: 'string',
        enum: [...commercialListingTypes],
      },
      ...Object.fromEntries(
        Object.entries({
          ...countryAttributeSchemas,
          ...commercialOfficeAttributeSchemas,
          ...accessibilityAttributeSchemas,
        }).map(([code, schema]) => [
          code,
          z.toJSONSchema(schema, { io: 'input' }),
        ]),
      ),
      new_build_sale_contract: z.toJSONSchema(newBuildSaleContractSchema, {
        io: 'input',
      }),
    },
  });
export const createSchema = z
  .object({
    organizationId: uuid.optional(),
    category: codeSchema,
    address: listingAddressSchema,
    buildingId: uuid.optional(),
    floorId: uuid.optional(),
    unitNumber: z.string().max(50).optional(),
    attributes: propertyAttributesSchema.default({}),
  })
  .strict();
export interface Property {
  id: string;
  created_by: string;
  organization_id: string | null;
  category_code: string;
  address_id: string;
  building_id: string | null;
  floor_id: string | null;
  attributes: Record<string, unknown>;
  version: number;
}

export function canRelocatePublishedProperty(property: Property) {
  return property.building_id === null && property.floor_id === null;
}

function isFlatOrRoom(category: string) {
  return usesFlatMeasurements(category) || category === 'room';
}

function requirePublicHouseAddress(
  category: string,
  address: {
    formatted: string;
    locality: string;
    district?: string | null | undefined;
  },
) {
  if (
    isFlatOrRoom(category) &&
    hasPrivateUnit(address.formatted, address.locality, address.district)
  )
    throw new BadRequestException(
      'Укажите адрес дома без номера квартиры или комнаты.',
    );
}

function requireRelocatablePublishedProperty(property: Property) {
  if (!canRelocatePublishedProperty(property))
    throw new ConflictException(
      'Объект привязан к корпусу или этажу. Адрес меняется в карточке корпуса.',
    );
}

@Injectable()
export class Properties {
  constructor(
    private readonly db: Database,
    private readonly orgs: Organizations,
    private readonly catalog: Catalog,
    private readonly geo: Geo,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
    private readonly quotas: PublicationQuotas,
  ) {}
  async access(
    actor: Actor,
    id: string,
    sql: Sql = this.db.pool,
    lock = false,
  ): Promise<Property> {
    const [property] = await this.db.rows<Property>(
      `SELECT * FROM properties WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
      [parse(uuid, id)],
      sql,
    );
    if (!property) throw new NotFoundException();
    if (property.organization_id)
      await this.orgs.permission(actor, property.organization_id, false, sql);
    else if (property.created_by !== actor.id && actor.role !== 'admin')
      throw new ForbiddenException();
    return property;
  }
  async checkListingAddress(
    property: Property,
    sql: Sql,
    replacement?: PublishedEditAddress,
  ) {
    const address =
      replacement ?? (await this.geo.read(property.address_id, sql));
    if (!address) throw new BadRequestException('Address required');
    requirePublicHouseAddress(property.category_code, address);
  }
  async complete(
    property: Property,
    sql: Sql,
    manualDeal?: string,
    replacement?: PublishedEditAddress,
  ) {
    const catalog = await this.catalog.definitions(property.category_code, sql);
    const definitions = manualDeal
      ? catalog.map((field) =>
          manualListingDefinition(property.category_code, field),
        )
      : catalog;
    validateAttributes(
      definitions,
      property.attributes,
      true,
      property.category_code,
    );
    if (manualDeal)
      requireManualAttributes(
        manualDeal,
        property.category_code,
        property.attributes,
        undefined,
        definitions,
      );
    await this.checkListingAddress(property, sql, replacement);
  }
  async resolveActiveEditAddress(
    sql: Sql,
    property: Property,
    address: PublishedEditAddress,
    alreadyConfirmed?: PublishedEditAddress,
  ) {
    requirePublicHouseAddress(property.category_code, address);
    const stored = await this.geo.read(property.address_id, sql);
    // A provider can omit the district. Keep it only if it is safe to reuse.
    const keepDistrict =
      !isFlatOrRoom(property.category_code) ||
      !hasPrivateUnit(stored?.district);
    const matchesStored = (candidate: PublishedEditAddress) =>
      stored &&
      sameHouseAddress(stored, candidate) &&
      stored.latitude === candidate.latitude &&
      stored.longitude === candidate.longitude &&
      ((candidate.district === undefined && keepDistrict) ||
        candidate.district === stored.district);

    if (matchesStored(address)) return undefined;
    requireRelocatablePublishedProperty(property);

    const confirmed =
      alreadyConfirmed && isDeepStrictEqual(address, alreadyConfirmed)
        ? alreadyConfirmed
        : await this.geo.confirmPublishedEditAddress(address);
    requirePublicHouseAddress(property.category_code, confirmed);
    return matchesStored(confirmed) ? undefined : confirmed;
  }
  createActiveEditAddress(
    sql: Sql,
    property: Property,
    address: PublishedEditAddress,
  ) {
    requireRelocatablePublishedProperty(property);
    return this.geo.create(sql, address, 'geocoder');
  }
  async create(actor: Actor, body: unknown, key: unknown) {
    listingSeller(actor);
    const input = parse(createSchema, body);
    return this.idem.run(
      actor,
      'property.create',
      key,
      input,
      async (sql) => {
        await this.quotas.assertCanCreate(sql, actor.id);
        return this.createWithSql(actor, input, sql);
      },
      async (sql) => {
        if (input.organizationId)
          await this.orgs.permission(actor, input.organizationId, false, sql);
      },
    );
  }
  async createWithSql(
    actor: Actor,
    input: z.infer<typeof createSchema>,
    sql: Sql,
  ) {
    listingSeller(actor);
    if (input.organizationId)
      await this.orgs.permission(actor, input.organizationId, false, sql);
    requirePublicHouseAddress(input.category, input.address);
    validateAttributes(
      await this.catalog.definitions(input.category, sql),
      input.attributes,
      false,
      input.category,
    );
    validateManualRoomArea(input.category, input.attributes);
    requireManualAttributes('', input.category, input.attributes);
    const attributes = withBalconyPresence(input.category, input.attributes);
    if (input.buildingId) {
      const [building] = await this.db.rows<{ organization_id: string }>(
        'SELECT organization_id FROM buildings WHERE id=$1',
        [input.buildingId],
        sql,
      );
      if (!building || building.organization_id !== input.organizationId)
        throw new ForbiddenException('Building organization mismatch');
    }
    if (input.floorId) {
      const [floor] = await this.db.rows<{ building_id: string }>(
        'SELECT s.building_id FROM floors f JOIN sections s ON s.id=f.section_id WHERE f.id=$1',
        [input.floorId],
        sql,
      );
      if (!floor || floor.building_id !== input.buildingId)
        throw new BadRequestException('Floor/building mismatch');
    }
    const addressId = await this.geo.create(sql, input.address);
    const [property] = await this.db.rows<Property>(
      'INSERT INTO properties(created_by,organization_id,category_code,address_id,building_id,floor_id,unit_number,attributes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
      [
        actor.id,
        input.organizationId ?? null,
        input.category,
        addressId,
        input.buildingId ?? null,
        input.floorId ?? null,
        input.unitNumber ?? null,
        JSON.stringify(attributes),
      ],
      sql,
    );
    await this.audit.record(
      sql,
      actor.id,
      'property.created',
      'property',
      property!.id,
      input,
    );
    return property!;
  }
  async get(actor: Actor, id: string) {
    const property = await this.access(actor, id);
    return { ...property, address: await this.geo.read(property.address_id) };
  }
  async patch(actor: Actor, id: string, body: unknown) {
    listingSeller(actor);
    const input = parse(
      z
        .object({
          version: z.number().int().positive(),
          attributes: propertyAttributesSchema.optional(),
          address: listingAddressSchema.optional(),
        })
        .strict(),
      body,
    );
    return this.db.transaction(async (sql) => {
      const property = await this.access(actor, id, sql, true);
      if (property.version !== input.version)
        throw new ConflictException('Stale property version');
      const listings = await this.db.rows<{
        id: string;
        status: string;
        deal_type: string;
        deleted_at: Date | null;
      }>(
        'SELECT id,status,deal_type,deleted_at FROM listings WHERE property_id=$1 ORDER BY id FOR UPDATE',
        [id],
        sql,
      );
      if (input.address && listings.length && actor.role !== 'admin')
        throw new ForbiddenException('Listing address cannot be changed');
      if (
        listings.some((l) =>
          ['published', 'processing', 'moderation'].includes(l.status),
        )
      )
        throw new ConflictException(
          'Pause active listings before changing property',
        );
      if (input.address)
        requirePublicHouseAddress(property.category_code, input.address);
      validateAttributes(
        await this.catalog.definitions(property.category_code, sql),
        input.attributes ?? property.attributes,
        false,
        property.category_code,
      );
      if (input.attributes) {
        for (const deal of new Set(
          listings
            .filter((item) => !item.deleted_at)
            .map((item) => item.deal_type),
        )) {
          requireManualAttributes(
            deal,
            property.category_code,
            input.attributes,
            property.attributes,
          );
        }
        validateManualRoomArea(
          property.category_code,
          input.attributes,
          property.attributes,
        );
        if (
          listings.length &&
          !listings.some(({ deal_type }) => deal_type === 'long_rent')
        )
          validateOfferedRoomCount(
            input.attributes.rooms_for_rent,
            '',
            property.attributes.rooms_for_rent,
          );
        const saleContract = input.attributes.new_build_sale_contract;
        if (
          saleContract !== property.attributes.new_build_sale_contract &&
          listings.some(
            ({ deal_type, deleted_at }) => !deleted_at && deal_type !== 'sale',
          )
        )
          validateNewBuildSaleContract(
            '',
            property.category_code,
            saleContract,
          );
      }
      const attributes = input.attributes
        ? withBalconyPresence(
            property.category_code,
            input.attributes,
            property.attributes,
          )
        : property.attributes;
      const addressId = input.address
        ? await this.geo.create(sql, input.address)
        : property.address_id;
      const [updated] = await this.db.rows<Property>(
        'UPDATE properties SET attributes=$2,address_id=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',
        [id, JSON.stringify(attributes), addressId],
        sql,
      );
      for (const listing of listings) {
        await sql.query(
          "UPDATE listings SET status=CASE WHEN status IN ('draft','paused','rejected') THEN 'draft' ELSE status END,version=version+1,updated_at=now() WHERE id=$1",
          [listing.id],
        );
        await this.audit.history(
          sql,
          actor.id,
          listing.id,
          'listing.property.changed',
          property,
          updated!,
        );
      }
      await this.audit.record(
        sql,
        actor.id,
        'property.changed',
        'property',
        id,
        { before: property, after: updated },
      );
      return updated!;
    });
  }
}
@Controller('v1/properties')
export class PropertyController {
  constructor(private readonly properties: Properties) {}
  @Post() create(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.properties.create(actor, body, key);
  }
  @Get(':id') get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.properties.get(actor, id);
  }
  @Patch(':id') patch(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.properties.patch(actor, id, body);
  }
}
@Module({
  imports: [
    OrganizationsModule,
    CatalogModule,
    GeoModule,
    PublicationQuotaModule,
  ],
  controllers: [PropertyController],
  providers: [Properties, Idempotency],
  exports: [Properties],
})
export class PropertiesModule {}
