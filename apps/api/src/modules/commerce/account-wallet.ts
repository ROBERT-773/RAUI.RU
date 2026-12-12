import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { Actor, CurrentActor, parse } from '../../common/security';
import { Database } from '../database/database';

const walletPage = z.strictObject({ before: z.uuid().optional() });
const pageSize = 20;
const money = z.string().regex(/^-?\d+$/);
const integer = z.int().nonnegative();
const walletEntry = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['top_up', 'placement', 'package', 'refund']),
  state: z.enum(['pending', 'posted', 'failed', 'cancelled']),
  amountMinor: money,
  createdAt: z.iso.datetime({ offset: true }),
});
const placementPackage = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  priceMinor: z.string().regex(/^\d+$/),
  placementsTotal: integer,
  placementsUsed: integer,
  promotionsTotal: integer,
  promotionsUsed: integer,
  region: z.string().nullable(),
  propertyType: z.string().nullable(),
});
export const walletResponse = z.strictObject({
  currency: z.literal('RUB'),
  balanceMinor: money,
  items: z.array(walletEntry).max(pageSize),
  nextCursor: z.uuid().nullable(),
  packages: z.array(placementPackage),
});
type WalletEntry = z.infer<typeof walletEntry>;
type PlacementPackage = z.infer<typeof placementPackage>;

@Controller('v1/account/wallet')
export class AccountWalletController {
  constructor(private readonly db: Database) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@CurrentActor() actor: Actor, @Query() query: unknown) {
    if (actor.role !== 'agent' && actor.role !== 'agency')
      throw new ForbiddenException();
    const { before } = parse(walletPage, query);
    // Balance, page and entitlements share a database snapshot. Cursor lookups
    // are scoped to the same account even if an unrelated entry ID is supplied.
    const [wallet] = await this.db.rows<{
      balanceMinor: string;
      items: WalletEntry[];
      packages: PlacementPackage[];
    }>(
      `WITH history AS (
         SELECT id,kind,state,amount_minor::text AS "amountMinor",created_at AS "createdAt"
         FROM account_wallet_entries
         WHERE user_id=$1 AND ($2::uuid IS NULL OR (created_at,id) < (
           SELECT created_at,id FROM account_wallet_entries WHERE user_id=$1 AND id=$2))
         ORDER BY created_at DESC,id DESC LIMIT $3
       ), packages AS (
         SELECT id,title,starts_at AS "startsAt",ends_at AS "endsAt",price_minor::text AS "priceMinor",
           placements_total AS "placementsTotal",placements_used AS "placementsUsed",
           promotions_total AS "promotionsTotal",promotions_used AS "promotionsUsed",
           region,property_type AS "propertyType"
         FROM account_placement_packages WHERE user_id=$1
       )
       SELECT
         (SELECT coalesce(sum(amount_minor),0)::text FROM account_wallet_entries WHERE user_id=$1 AND state='posted') AS "balanceMinor",
         coalesce((SELECT jsonb_agg(h ORDER BY h."createdAt" DESC,h.id DESC) FROM history h),'[]'::jsonb) AS items,
         coalesce((SELECT jsonb_agg(p ORDER BY p."endsAt" DESC,p.id DESC) FROM packages p),'[]'::jsonb) AS packages`,
      [actor.id, before ?? null, pageSize + 1],
    );
    const { balanceMinor, items, packages } = wallet!;
    const nextCursor = items.length > pageSize ? items[pageSize - 1]!.id : null;
    return {
      currency: 'RUB',
      balanceMinor,
      items: items.slice(0, pageSize),
      nextCursor,
      packages,
    };
  }
}
