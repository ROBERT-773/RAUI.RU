import {
  Body,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  Idempotency,
  parse,
  seller,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import {
  Organizations,
  OrganizationsModule,
} from '../organizations/organizations';
import { Audit } from '../audit/audit';
import { Geo, GeoModule, addressSchema } from '../geo/geo';

export const buildingCompletionStatus = z.enum([
  'under_construction',
  'completed',
]);
export const buildingCompletionFields = {
  completionDate: z.iso.date().nullable().optional(),
  completionStatus: buildingCompletionStatus.nullable().optional(),
};
export const buildingCompletionUpdate = z
  .strictObject({
    version: z.number().int().positive(),
    ...buildingCompletionFields,
  })
  .refine(
    (input) =>
      input.completionDate !== undefined ||
      input.completionStatus !== undefined,
    'Provide a planned completion date or a completion status',
  )
  .meta({
    anyOf: [
      { required: ['completionDate'] },
      { required: ['completionStatus'] },
    ],
  });
export const buildingCompletionResponse = z.strictObject({
  id: uuid,
  completion_date: z.iso.date().nullable(),
  completion_status: buildingCompletionStatus.nullable(),
  version: z.number().int().positive(),
});

@Injectable()
export class Structures {
  constructor(
    private readonly db: Database,
    private readonly orgs: Organizations,
    private readonly geo: Geo,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
  ) {}
  async developer(actor: Actor, id: string, sql: Sql = this.db.pool) {
    const member = await this.orgs.permission(actor, id, false, sql);
    if (member.kind !== 'developer')
      throw new ForbiddenException('Developer organization required');
  }
  async create(
    actor: Actor,
    kind: 'complex' | 'building' | 'section' | 'floor',
    body: unknown,
    key: unknown,
  ) {
    seller(actor);
    const input = parse(
      z.discriminatedUnion('kind', [
        z
          .object({
            kind: z.literal('complex'),
            organizationId: uuid,
            name: z.string().min(1).max(200),
            address: addressSchema,
          })
          .strict(),
        z
          .object({
            kind: z.literal('building'),
            organizationId: uuid,
            name: z.string().min(1).max(200),
            address: addressSchema,
            complexId: uuid.optional(),
            ...buildingCompletionFields,
          })
          .strict(),
        z
          .object({
            kind: z.literal('section'),
            buildingId: uuid,
            name: z.string().min(1).max(100),
          })
          .strict(),
        z
          .object({
            kind: z.literal('floor'),
            sectionId: uuid,
            number: z.number().int().min(-10).max(200),
          })
          .strict(),
      ]),
      { ...(typeof body === 'object' && body !== null ? body : {}), kind },
    );
    return this.idem.run(
      actor,
      `structure.${kind}`,
      key,
      input,
      async (sql) => {
        let result: { id: string };
        if (input.kind === 'complex' || input.kind === 'building') {
          await this.developer(actor, input.organizationId, sql);
          const address = await this.geo.create(sql, input.address);
          if (input.kind === 'complex')
            [result] = (await this.db.rows<{ id: string }>(
              'INSERT INTO residential_complexes(organization_id,name,address_id) VALUES($1,$2,$3) RETURNING *',
              [input.organizationId, input.name, address],
              sql,
            )) as [{ id: string }];
          else {
            if (input.complexId) {
              const [complex] = await this.db.rows<{ organization_id: string }>(
                'SELECT organization_id FROM residential_complexes WHERE id=$1',
                [input.complexId],
                sql,
              );
              if (complex?.organization_id !== input.organizationId)
                throw new BadRequestException('Complex organization mismatch');
            }
            [result] = (await this.db.rows<{ id: string }>(
              `INSERT INTO buildings(organization_id,name,address_id,complex_id,completion_date,completion_status)
                 VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
              [
                input.organizationId,
                input.name,
                address,
                input.complexId ?? null,
                input.completionDate ?? null,
                input.completionStatus ?? null,
              ],
              sql,
            )) as [{ id: string }];
          }
        } else {
          const [building] = await this.db.rows<{
            id: string;
            organization_id: string;
          }>(
            input.kind === 'section'
              ? 'SELECT id,organization_id FROM buildings WHERE id=$1'
              : 'SELECT b.id,b.organization_id FROM buildings b JOIN sections s ON s.building_id=b.id WHERE s.id=$1',
            [input.kind === 'section' ? input.buildingId : input.sectionId],
            sql,
          );
          if (!building)
            throw new BadRequestException('Parent structure missing');
          await this.developer(actor, building.organization_id, sql);
          [result] = (await this.db.rows<{ id: string }>(
            input.kind === 'section'
              ? 'INSERT INTO sections(building_id,name) VALUES($1,$2) RETURNING *'
              : 'INSERT INTO floors(section_id,number) VALUES($1,$2) RETURNING *',
            input.kind === 'section'
              ? [input.buildingId, input.name]
              : [input.sectionId, input.number],
            sql,
          )) as [{ id: string }];
        }
        await this.audit.record(
          sql,
          actor.id,
          `${kind}.created`,
          kind,
          result.id,
          input,
        );
        return result;
      },
      async (sql) => {
        if ('organizationId' in input)
          return this.developer(actor, input.organizationId, sql);
        const [building] = await this.db.rows<{ organization_id: string }>(
          input.kind === 'section'
            ? 'SELECT organization_id FROM buildings WHERE id=$1'
            : 'SELECT b.organization_id FROM buildings b JOIN sections s ON s.building_id=b.id WHERE s.id=$1',
          [input.kind === 'section' ? input.buildingId : input.sectionId],
          sql,
        );
        if (!building)
          throw new BadRequestException('Parent structure missing');
        return this.developer(actor, building.organization_id, sql);
      },
    );
  }
  async updateBuildingCompletion(
    actor: Actor,
    buildingId: string,
    body: unknown,
    key: unknown,
  ) {
    seller(actor);
    const id = parse(uuid, buildingId);
    const input = parse(buildingCompletionUpdate, body);
    let organizationId: string;
    return this.idem.run(
      actor,
      'building.completion:' + id,
      key,
      input,
      async (sql) => {
        const [updated] = await this.db.rows<
          z.infer<typeof buildingCompletionResponse>
        >(
          `UPDATE buildings
              SET completion_date=CASE WHEN $1::boolean THEN $2::date ELSE completion_date END,
                  completion_status=CASE WHEN $3::boolean THEN $4::text ELSE completion_status END,
                  version=version+1
            WHERE id=$5 AND organization_id=$6 AND version=$7
            RETURNING id,completion_date::text AS completion_date,completion_status,version`,
          [
            input.completionDate !== undefined,
            input.completionDate ?? null,
            input.completionStatus !== undefined,
            input.completionStatus ?? null,
            id,
            organizationId,
            input.version,
          ],
          sql,
        );
        if (!updated) throw new ConflictException('Stale building version');
        await this.audit.record(
          sql,
          actor.id,
          'building.completion.updated',
          'building',
          id,
          updated,
        );
        return updated;
      },
      async (sql) => {
        const [building] = await this.db.rows<{ organization_id: string }>(
          'SELECT organization_id FROM buildings WHERE id=$1',
          [id],
          sql,
        );
        if (!building) throw new NotFoundException('Building missing');
        organizationId = building.organization_id;
        await this.developer(actor, organizationId, sql);
      },
    );
  }
  async hierarchy(actor: Actor, organizationId: string) {
    await this.developer(actor, organizationId);
    return {
      units: await this.db.rows(
        `SELECT p.id,p.building_id,p.floor_id,p.unit_number,p.attributes,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l.id,'price',l.price,'status',l.status,'dealType',l.deal_type) ORDER BY l.id) FROM listings l WHERE l.property_id=p.id AND l.organization_id=$1),'[]') AS offers FROM properties p WHERE p.organization_id=$1 ORDER BY p.id LIMIT 100`,
        [organizationId],
      ),
      complexes: await this.db.rows(
        'SELECT * FROM residential_complexes WHERE organization_id=$1 ORDER BY id LIMIT 100',
        [organizationId],
      ),
      buildings: await this.db.rows(
        `SELECT id,organization_id,complex_id,address_id,name,completion_date::text AS completion_date,
                completion_status,version,created_at
           FROM buildings WHERE organization_id=$1 ORDER BY id LIMIT 100`,
        [organizationId],
      ),
      sections: await this.db.rows(
        'SELECT s.* FROM sections s JOIN buildings b ON b.id=s.building_id WHERE b.organization_id=$1 ORDER BY s.id LIMIT 100',
        [organizationId],
      ),
      floors: await this.db.rows(
        'SELECT f.* FROM floors f JOIN sections s ON s.id=f.section_id JOIN buildings b ON b.id=s.building_id WHERE b.organization_id=$1 ORDER BY f.id LIMIT 100',
        [organizationId],
      ),
    };
  }
}
@Controller('v1/structures')
export class StructureController {
  constructor(private readonly structures: Structures) {}
  @Post('complexes') complex(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.structures.create(actor, 'complex', body, key);
  }
  @Post('buildings') building(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.structures.create(actor, 'building', body, key);
  }
  @Patch('buildings/:id') updateBuildingCompletion(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.structures.updateBuildingCompletion(actor, id, body, key);
  }
  @Post('sections') section(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.structures.create(actor, 'section', body, key);
  }
  @Post('floors') floor(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.structures.create(actor, 'floor', body, key);
  }
  @Get(':organizationId') hierarchy(
    @CurrentActor() actor: Actor,
    @Param('organizationId') id: string,
  ) {
    return this.structures.hierarchy(actor, parse(uuid, id));
  }
}
@Module({
  imports: [OrganizationsModule, GeoModule],
  controllers: [StructureController],
  providers: [Structures, Idempotency],
  exports: [Structures],
})
export class StructuresModule {}
