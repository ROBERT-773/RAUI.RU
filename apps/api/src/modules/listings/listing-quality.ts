import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  parse,
  pendingSellerInventory,
  uuid,
} from '../../common/security';
import { Database } from '../database/database';
import { Organizations } from '../organizations/organizations';
import { requireInventoryRead } from './form-drafts';

const day = 86_400_000;
const filters = z
  .object({
    organization: uuid.optional(),
    days: z.enum(['30', '60', '90']).default('30'),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    asOf: z.iso.datetime().optional(),
    afterTime: z.iso.datetime().optional(),
    afterId: uuid.optional(),
    group: z.enum(['reason', 'employee']).default('reason'),
    value: z.string().min(1).max(2000).optional(),
  })
  .strict()
  .refine((q) => Boolean(q.afterTime) === Boolean(q.afterId))
  .refine(
    (q) =>
      (!q.from && !q.to) ||
      Boolean(
        q.from &&
        q.to &&
        q.from <= q.to &&
        Date.parse(q.to) - Date.parse(q.from) <= 366 * day,
      ),
  );

// The owner of an object may see their cases. Only current company managers
// can inspect another employee's cases, including when no company is selected.
const inventoryScope = (
  personalOnly: boolean,
) => `WITH inventory AS MATERIALIZED (
  SELECT l.id, l.title, l.seller_id, l.status, l.property_id FROM listings l
  WHERE l.deleted_at IS NULL AND ($2::uuid IS NULL OR l.organization_id=$2)
  AND ((l.organization_id IS NULL AND l.seller_id=$1) OR (${personalOnly ? 'false' : 'true'} AND EXISTS (
    SELECT 1 FROM memberships m JOIN organizations o ON o.id=m.organization_id
    WHERE m.organization_id=l.organization_id AND m.user_id=$1 AND m.active AND o.active
    AND (l.seller_id=$1 OR m.role IN ('owner','admin'))
  )))
), checked AS (
  SELECT c.id, c.state, c.reason, c.resolved_at, i.id AS listing_id,
         i.seller_id, i.title, i.status, i.property_id FROM inventory i
  JOIN moderation_cases c ON c.listing_id=i.id
  WHERE c.active_edit_id IS NULL AND c.state IN ('approved','rejected') AND c.resolved_at >= $3::timestamptz
    AND c.resolved_at < $4::timestamptz
)`;

@Injectable()
export class ListingQualityReports {
  constructor(
    private readonly db: Database,
    private readonly orgs: Organizations,
  ) {}

  async report(actor: Actor, query: unknown) {
    requireInventoryRead(actor);
    const q = parse(filters, query);
    const personalOnly = pendingSellerInventory(actor);
    if (personalOnly && q.organization) throw new ForbiddenException();
    const scoped = inventoryScope(personalOnly);
    const asOf = new Date(
      Math.min(Date.now(), q.asOf ? Date.parse(q.asOf) : Infinity),
    );
    const moscowToday = new Date(asOf.getTime() + 3 * 3600_000)
      .toISOString()
      .slice(0, 10);
    const midnight = (date: string) => Date.parse(date + 'T00:00:00+03:00');
    const from = q.from
      ? midnight(q.from)
      : midnight(moscowToday) - (Number(q.days) - 1) * day;
    const until = Math.min(
      q.to ? midnight(q.to) + day : Infinity,
      asOf.getTime(),
    );
    const params = [
      actor.id,
      q.organization ?? null,
      new Date(from),
      new Date(until),
    ];
    const key =
      q.group === 'employee'
        ? 'c.seller_id::text'
        : "COALESCE(NULLIF(c.reason,''),'Причина не указана')";
    const who = q.group === 'employee' ? 'u.display_name' : key;
    return this.db.transaction(async (sql) => {
      await sql.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      if (q.organization)
        await this.orgs.permission(actor, q.organization, false, sql);
      const [summary] = await this.db.rows<{
        checks: number;
        approved: number;
        corrections: number;
      }>(
        scoped +
          `
        SELECT COUNT(*)::int AS checks, (COUNT(*) FILTER (WHERE state='approved'))::int AS approved,
               (SELECT count(*)::int FROM inventory WHERE status='rejected') AS corrections
        FROM checked`,
        params,
        sql,
      );
      const groups = await this.db.rows<{
        value: string;
        label: string;
        count: number;
      }>(
        scoped +
          `
        SELECT ${key} AS value, ${who} AS label, count(*)::int AS count FROM checked c
        JOIN users u ON u.id=c.seller_id WHERE c.state='rejected'
        GROUP BY 1,2 ORDER BY count DESC,label,value`,
        params,
        sql,
      );
      const items = await this.db.rows<{ id: string; resolvedAt: string }>(
        scoped +
          `
        SELECT c.id, c.listing_id AS "listingId", c.title, c.status, a.formatted AS address,
          c.seller_id AS "sellerId", u.display_name AS employee,
          COALESCE(NULLIF(c.reason,''),'Причина не указана') AS reason,
          to_char(c.resolved_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "resolvedAt",
          (SELECT h.after_data->>'section' FROM listing_history h WHERE h.listing_id=c.listing_id
             AND h.event='moderation.decided' AND h.after_data->>'caseId'=c.id::text
             ORDER BY h.id DESC LIMIT 1) AS target
        FROM checked c JOIN users u ON u.id=c.seller_id JOIN properties p ON p.id=c.property_id
        JOIN addresses a ON a.id=p.address_id WHERE c.state='rejected' AND ($5::text IS NULL OR ${key}=$5)
        AND ($6::timestamptz IS NULL OR (c.resolved_at,c.id)<($6::timestamptz,$7::uuid))
        ORDER BY c.resolved_at DESC,c.id DESC LIMIT 51`,
        [...params, q.value ?? null, q.afterTime ?? null, q.afterId ?? null],
        sql,
      );
      const next =
        items.length > 50
          ? { afterTime: items[49]!.resolvedAt, afterId: items[49]!.id }
          : null;
      return {
        ...summary,
        asOf: asOf.toISOString(),
        groups,
        total: groups.reduce(
          (sum, g) => sum + (!q.value || g.value === q.value ? g.count : 0),
          0,
        ),
        items: items.slice(0, 50),
        next,
      };
    });
  }
}

@Controller('v1/account/listing-quality')
export class ListingQualityController {
  constructor(private readonly reports: ListingQualityReports) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.report(actor, query);
  }
}
