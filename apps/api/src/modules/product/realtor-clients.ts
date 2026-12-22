import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, type SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor, type Actor, parse, uuid } from '../../common/security';
import { Database } from '../database/database';

const status = z.enum(['new', 'active', 'archived']);
const page = z
  .object({
    q: z.string().trim().max(200).optional(),
    after: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .strict();
const workQuery = page.extend({
  status: status.optional(),
  profile: uuid.optional(),
});
const addObject = z
  .object({
    profileId: uuid,
    name: z.string().trim().min(1).max(200).optional(),
    listingId: uuid,
  })
  .strict();
const changeStatus = z
  .object({ version: z.number().int().positive(), status })
  .strict();

type WorkRow = {
  id: string;
  profile_id: string;
  display_name: string;
  status: z.infer<typeof status>;
  version: number;
  listing_id: string | null;
  listing_title: string | null;
  address: string | null;
  deal_type: string | null;
  thread_id: string | null;
};
type ListingChoice = {
  id: string;
  title: string;
  address: string;
  deal_type: string;
  price: number | string | null;
};

function professional(actor: Actor) {
  if (!['agent', 'agency'].includes(actor.role)) throw new ForbiddenException();
}
// An editor of a colleague's organization listing does not own its client relationship.
export const ownClientListing = `l.seller_id=$1 AND l.deleted_at IS NULL AND (l.organization_id IS NULL OR EXISTS(
  SELECT 1 FROM organizations o JOIN memberships m ON m.organization_id=o.id
  WHERE o.id=l.organization_id AND o.active AND m.active AND m.user_id=$1))`;
function resultPage<T extends { id: string }>(items: T[], limit: number) {
  if (items.length <= limit) return { items, cursor: null };
  return { items: items.slice(0, limit), cursor: items[limit - 1]!.id };
}

@Injectable()
export class RealtorClientWork {
  constructor(private readonly db: Database) {}

  async list(actor: Actor, query: unknown) {
    professional(actor);
    const q = parse(workQuery, query);
    const items = await this.db.rows<WorkRow>(
      `
      SELECT w.id,w.profile_id,coalesce(p.manual_name,u.display_name) AS display_name,
        w.status,w.version,l.id AS listing_id,l.title AS listing_title,a.formatted AS address,
        l.deal_type,t.id AS thread_id
      FROM realtor_client_profiles p JOIN realtor_client_objects w ON w.profile_id=p.id
      LEFT JOIN users u ON u.id=p.buyer_id
      LEFT JOIN listings l ON l.id=w.listing_id AND ${ownClientListing}
      LEFT JOIN properties prop ON prop.id=l.property_id LEFT JOIN addresses a ON a.id=prop.address_id
      LEFT JOIN inquiry_threads t ON t.seller_id=p.agent_id AND t.buyer_id=p.buyer_id AND t.listing_id=w.listing_id
      WHERE p.agent_id=$1 AND ($2::uuid IS NULL OR w.id>$2)
        AND ($3::text IS NULL OR w.status=$3) AND ($4::uuid IS NULL OR p.id=$4)
        AND ($5::text IS NULL OR strpos(lower(coalesce(p.manual_name,u.display_name)),lower($5))>0
          OR strpos(lower(a.formatted),lower($5))>0)
      ORDER BY w.id LIMIT $6`,
      [
        actor.id,
        q.after ?? null,
        q.status ?? null,
        q.profile ?? null,
        q.q || null,
        q.limit + 1,
      ],
    );
    return resultPage(items, q.limit);
  }

  async listings(actor: Actor, query: unknown) {
    professional(actor);
    const q = parse(page, query);
    const items = await this.db.rows<ListingChoice>(
      `
      SELECT l.id,l.title,a.formatted AS address,l.deal_type,l.price
      FROM listings l JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id
      WHERE ${ownClientListing} AND ($2::uuid IS NULL OR l.id>$2)
        AND ($3::text IS NULL OR strpos(lower(l.title),lower($3))>0 OR strpos(lower(a.formatted),lower($3))>0)
      ORDER BY l.id LIMIT $4`,
      [actor.id, q.after ?? null, q.q || null, q.limit + 1],
    );
    return resultPage(items, q.limit);
  }

  async add(actor: Actor, body: unknown) {
    professional(actor);
    const input = parse(addObject, body);
    return this.db.transaction(async (sql) => {
      const [listing] = await this.db.rows<{ organization_id: string | null }>(
        'SELECT organization_id FROM listings WHERE id=$2 AND seller_id=$1 AND deleted_at IS NULL FOR SHARE',
        [actor.id, input.listingId],
        sql,
      );
      if (!listing) throw new NotFoundException('Объект недоступен.');
      if (listing.organization_id) {
        const access = await sql.query(
          `SELECT m.user_id FROM memberships m JOIN organizations o ON o.id=m.organization_id
          WHERE m.user_id=$1 AND o.id=$2 AND o.active AND m.active FOR SHARE OF o,m`,
          [actor.id, listing.organization_id],
        );
        if (!access.rows.length)
          throw new NotFoundException('Объект недоступен.');
      }
      if (input.name)
        await sql.query(
          `INSERT INTO realtor_client_profiles(id,agent_id,manual_name) VALUES($1,$2,$3)
        ON CONFLICT (id) DO NOTHING`,
          [input.profileId, actor.id, input.name],
        );
      const [profile] = await this.db.rows<{ manual_name: string | null }>(
        'SELECT manual_name FROM realtor_client_profiles WHERE id=$1 AND agent_id=$2 FOR UPDATE',
        [input.profileId, actor.id],
        sql,
      );
      if (!profile) throw new NotFoundException('Клиент недоступен.');
      if (input.name && profile.manual_name !== input.name)
        throw new ConflictException('Имя клиента изменилось.');
      const [row] = await this.db.rows<{ id: string }>(
        `
        INSERT INTO realtor_client_objects(profile_id,listing_id,status) VALUES($1,$2,'active')
        ON CONFLICT (profile_id,listing_id) DO UPDATE SET listing_id=EXCLUDED.listing_id RETURNING id`,
        [input.profileId, input.listingId],
        sql,
      );
      return { id: row!.id, profileId: input.profileId };
    });
  }

  async setStatus(actor: Actor, id: string, body: unknown) {
    professional(actor);
    const itemId = parse(uuid, id),
      input = parse(changeStatus, body);
    return this.db.transaction(async (sql) => {
      const [row] = await this.db.rows<{
        version: number;
        status: WorkRow['status'];
      }>(
        `
        SELECT w.version,w.status FROM realtor_client_objects w JOIN realtor_client_profiles p ON p.id=w.profile_id
        WHERE w.id=$1 AND p.agent_id=$2 FOR UPDATE OF w`,
        [itemId, actor.id],
        sql,
      );
      if (!row) throw new NotFoundException();
      if (row.status === input.status) return { version: row.version };
      if (row.version !== input.version)
        throw new ConflictException(
          'Статус уже изменился. Проверьте актуальные данные.',
        );
      await sql.query(
        'UPDATE realtor_client_objects SET status=$2,version=version+1 WHERE id=$1',
        [itemId, input.status],
      );
      return { version: row.version + 1 };
    });
  }
}

@Controller('v1/account/clients')
export class RealtorClientController {
  constructor(private readonly work: RealtorClientWork) {}
  @Get('work') list(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.work.list(actor, query);
  }
  @Get('listings') listings(
    @CurrentActor() actor: Actor,
    @Query() query: unknown,
  ) {
    return this.work.listings(actor, query);
  }
  @Post('work')
  @ApiBody({ schema: z.toJSONSchema(addObject) as SchemaObject })
  add(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.work.add(actor, body);
  }
  @Patch('work/:id')
  @ApiBody({ schema: z.toJSONSchema(changeStatus) as SchemaObject })
  setStatus(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.work.setStatus(actor, id, body);
  }
}
