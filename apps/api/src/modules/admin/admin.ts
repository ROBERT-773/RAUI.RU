import { RegistrationApprovals } from './registration-approval';
import { Trust, TrustModule } from '../trust/trust';
import { RULE_VERSION } from '../ai/contracts';
import { visibleFindings } from './moderation-findings';
import { privatePhotoHint } from '../trust/photo-observation';
import { AdminDirectorySearch } from './directory-search';
import { hasLongRentDurationScope } from '../../common/long-rent-duration';
import {
  isRentalCommissionPayer,
  isShortRentTime,
  listingTermVisible,
  shortRentTimeKeys,
} from '@raui/types/product';
import { publicRoomAttributes } from '../../common/room-attributes';
import { StaffOverviewController, StaffOverviewMetrics } from './overview';
import {
  listingExternalMediaChanges,
  listingTermsForWrite,
  readListingExternalMedia,
} from '../listings/external-media';
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Res,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { Response } from 'express';
import { ObjectStorage, StorageModule } from '../media/storage';
import {
  AdminOnly,
  StaffPermissionOnly,
  staffPermissionChange,
  moderatorScopes,
  Actor,
  CurrentActor,
  Idempotency,
  parse,
  uuid,
  verified,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import { Audit } from '../audit/audit';
import {
  ListingPublicationModule,
  ListingPublications,
} from '../listings/publication-service';
import type { Listing } from '../listings/access';
import {
  PublicationQuotaModule,
  PublicationQuotas,
} from '../listings/publication-quota';

const reviewableListing = `(l.status='moderation' OR
  (l.status='published' AND (c.complaint_review OR e.state='pending')))`;
type ReviewScope = 'photo' | 'text' | 'both';
function specialistScope(grants: readonly string[]): ReviewScope {
  const photo = grants.includes('moderation.photo');
  const text = grants.includes('moderation.text');
  if (!photo && !text)
    throw new ForbiddenException('Staff permission required');
  return photo && text ? 'both' : photo ? 'photo' : 'text';
}
function readScope(reviewer: Actor) {
  const grants = reviewer.grantedStaffPermissions ?? [];
  if (reviewer.role === 'admin' || grants.includes('moderation.read')) return;
  return specialistScope(grants);
}
const scopeParts = (scope: ReviewScope) =>
  scope === 'both' ? ['photo', 'text'] : [scope];
// Only direct, current submissions can be split. Edits and complaint reviews
// require a reviewer who can inspect the complete context of a decision.
const specialistCase = (actor: string, parts: string) => `
  c.state='pending' AND c.active_edit_id IS NULL AND NOT c.complaint_review
  AND l.status='moderation' AND c.listing_version=l.version AND l.seller_id<>${actor}
  AND NOT EXISTS (SELECT FROM support_tickets t WHERE t.moderation_case_id=c.id)
  AND EXISTS (
    SELECT FROM unnest(${parts}::text[]) AS assigned(part)
    WHERE NOT EXISTS (
      SELECT FROM moderation_scope_approvals approved
      WHERE approved.case_id=c.id AND approved.listing_version=c.listing_version AND approved.scope=assigned.part
    )
  )`;
const reviewMedia = `(
  (m.listing_id=l.id OR m.active_edit_id=e.id)
  AND m.active_edit_discarded_at IS NULL
  AND (
    (e.fields->'media' IS NULL AND m.listing_id=l.id)
    OR (e.fields #> '{media,photoIds}') ? m.id::text
    OR (e.fields #> '{media,floorPlanIds}') ? m.id::text
    OR (m.kind='floor_plan' AND (e.fields #> '{media,floorPlanIds}') IS NULL AND m.listing_id=l.id)
  )
)`;
const reviewMediaKind = `CASE
  WHEN (e.fields #> '{media,photoIds}') ? m.id::text THEN 'photo'
  WHEN (e.fields #> '{media,floorPlanIds}') ? m.id::text THEN 'floor_plan'
  ELSE m.kind
END`;

@Injectable()
export class Administration {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly publications: ListingPublications,
    private readonly idem: Idempotency,
    private readonly storage: ObjectStorage,
    private readonly quotas: PublicationQuotas,
    private readonly trust: Trust,
  ) {}
  async mediaJobs() {
    return this.db.rows(
      'SELECT id,media_id,state,attempts,available_at,lease_until,last_error FROM media_jobs ORDER BY available_at LIMIT 100',
    );
  }
  async retryMedia(actor: Actor, id: string, key: unknown) {
    verified(actor);
    parse(uuid, id);
    return this.idem.run(actor, `media.retry:${id}`, key, {}, async (sql) => {
      const [job] = await this.db.rows<{ media_id: string }>(
        "UPDATE media_jobs SET state='pending',attempts=0,available_at=now(),lease_until=NULL,last_error=NULL WHERE id=$1 AND state='dead' RETURNING media_id",
        [id],
        sql,
      );
      if (!job) throw new ConflictException('Dead job required');
      await sql.query("UPDATE media SET state='queued' WHERE id=$1", [
        job.media_id,
      ]);
      await this.audit.record(
        sql,
        actor.id,
        'admin.media.retried',
        'media',
        job.media_id,
      );
      return { ok: true };
    });
  }
  async resources(kind: 'organizations' | 'properties' | 'listings') {
    const queries = {
      organizations:
        'SELECT id,name,kind,active,created_at FROM organizations ORDER BY id LIMIT 100',
      properties:
        'SELECT id,created_by,organization_id,category_code,address_id,version FROM properties ORDER BY id LIMIT 100',
      listings:
        'SELECT id,property_id,source_id,seller_id,organization_id,status,version FROM listings ORDER BY id LIMIT 100',
    };
    return this.db.rows(queries[kind]);
  }
  async users(after?: string, staff?: string, email?: string) {
    const filter = parse(
      z.object({
        after: uuid.optional(),
        staff: z.enum(['true', 'false']).optional(),
        email: z.string().trim().max(254).pipe(z.email()).optional(),
      }),
      { after, staff, email },
    );
    return this.db.rows(
      `SELECT u.id,u.email,u.display_name,u.role,u.active,u.email_verified_at,u.phone_verified_at,u.created_at,
         ARRAY(SELECT permission FROM staff_permission_grants g WHERE g.user_id=u.id ORDER BY permission) AS permissions
       FROM users u WHERE ($1::uuid IS NULL OR u.id>$1)
         AND (NOT $2::boolean OR u.role='admin' OR EXISTS (
           SELECT 1 FROM staff_permission_grants g WHERE g.user_id=u.id
         ))
         AND ($3::text IS NULL OR lower(u.email)=lower($3))
       ORDER BY u.id LIMIT 100`,
      [filter.after ?? null, filter.staff === 'true', filter.email ?? null],
    );
  }
  async user(actor: Actor, id: string, body: unknown) {
    verified(actor);
    if (id === actor.id)
      throw new ForbiddenException('Cannot change own admin privileges');
    const input = parse(
      z
        .object({
          active: z.boolean().optional(),
          role: z
            .enum(['buyer', 'owner', 'agent', 'agency', 'developer', 'admin'])
            .optional(),
        })
        .strict()
        .refine((v) => Object.keys(v).length > 0),
      body,
    );
    return this.db.transaction(async (sql) => {
      const [row] = await this.db.rows<{ id: string }>(
        'UPDATE users SET active=COALESCE($2,active),role=COALESCE($3,role),updated_at=now() WHERE id=$1 RETURNING id',
        [parse(uuid, id), input.active ?? null, input.role ?? null],
        sql,
      );
      if (!row) throw new NotFoundException();
      await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'admin.user.changed',
        'user',
        id,
        input,
      );
      return row;
    });
  }
  async permissions(id: string, sql?: Sql) {
    const [user] = await this.db.rows(
      'SELECT id FROM users WHERE id=$1',
      [parse(uuid, id)],
      sql,
    );
    if (!user) throw new NotFoundException();
    const grants = await this.db.rows<{ permission: string }>(
      'SELECT permission FROM staff_permission_grants WHERE user_id=$1 ORDER BY permission',
      [id],
      sql,
    );
    return { userId: id, permissions: grants.map((grant) => grant.permission) };
  }
  async permission(actor: Actor, id: string, body: unknown) {
    verified(actor);
    if (actor.role !== 'admin') throw new ForbiddenException();
    parse(uuid, id);
    if (id === actor.id)
      throw new ForbiddenException('Cannot change own admin privileges');
    const input = parse(staffPermissionChange, body);
    return this.db.transaction(async (sql) => {
      const [user] = await this.db.rows(
        'SELECT id,role FROM users WHERE id=$1 FOR UPDATE',
        [id],
        sql,
      );
      if (!user) throw new NotFoundException();
      if (
        user.role === 'admin' &&
        ('rights' in input ||
          (input.granted &&
            moderatorScopes.some((scope) => scope === input.permission)))
      )
        throw new ForbiddenException('Cannot assign scopes to administrators');
      if ('rights' in input) {
        const managed = input.revokeLegacyModeration
          ? [...moderatorScopes, 'moderation.read', 'moderation.decide']
          : moderatorScopes;
        await sql.query(
          'DELETE FROM staff_permission_grants WHERE user_id=$1 AND permission=ANY($2::text[]) AND NOT(permission=ANY($3::text[]))',
          [id, managed, input.rights],
        );
        await sql.query(
          `INSERT INTO staff_permission_grants(user_id,permission,granted_by)
           SELECT $1,permission,$3 FROM unnest($2::text[]) AS selected(permission)
           ON CONFLICT(user_id,permission) DO NOTHING`,
          [id, input.rights, actor.id],
        );
      } else if (input.granted)
        await sql.query(
          'INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,$2,$3) ON CONFLICT(user_id,permission) DO NOTHING',
          [id, input.permission, actor.id],
        );
      else
        await sql.query(
          'DELETE FROM staff_permission_grants WHERE user_id=$1 AND permission=$2',
          [id, input.permission],
        );
      await this.audit.record(
        sql,
        actor.id,
        'admin.staff.permission.changed',
        'user',
        id,
        input,
      );
      if ('rights' in input) return this.permissions(id, sql);
      return {
        userId: id,
        permission: input.permission,
        granted: input.granted,
      };
    });
  }
  async organization(actor: Actor, id: string, body: unknown) {
    verified(actor);
    const input = parse(z.object({ active: z.boolean() }).strict(), body);
    return this.db.transaction(async (sql) => {
      const result = await sql.query(
        'UPDATE organizations SET active=$2 WHERE id=$1 RETURNING id',
        [parse(uuid, id), input.active],
      );
      if (!result.rowCount) throw new NotFoundException();
      await this.audit.record(
        sql,
        actor.id,
        'admin.organization.changed',
        'organization',
        id,
        input,
      );
      return { id, active: input.active };
    });
  }
  async auditLog(query: unknown) {
    const input = parse(
      z.object({
        after: z.coerce.number().int().min(0).default(0),
        entityId: z.string().max(100).optional(),
      }),
      query,
    );
    return this.db.rows(
      'SELECT * FROM audit_events WHERE id>$1 AND ($2::text IS NULL OR entity_id=$2) ORDER BY id LIMIT 100',
      [input.after, input.entityId ?? null],
    );
  }
  async cases(query: unknown, reviewer: Actor) {
    const input = parse(
      z.object({
        q: z
          .string()
          .trim()
          .max(200)
          .refine((value) => !value.includes('\0'))
          .default(''),
        after: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(100),
      }),
      query,
    );
    const scope = readScope(reviewer);
    if (scope) {
      return this.db.rows(
        `SELECT c.id,c.listing_id,c.listing_version,c.state,c.created_at,
           CASE WHEN $6::text='photo' THEN '' ELSE l.title END AS title,
           CASE WHEN $6='both' THEN a.formatted ELSE '' END AS address,
           CASE WHEN $6='both' THEN l.price END AS price,$6 AS "reviewScope"
         FROM moderation_cases c JOIN listings l ON l.id=c.listing_id
         JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id
         WHERE ${specialistCase('$4', '$5')}
           AND ($1='' OR c.listing_id::text=lower($1) OR c.id::text=lower($1)
                OR ($6<>'photo' AND strpos(lower(l.title),lower($1))>0)
                OR ($6='both' AND strpos(lower(a.formatted),lower($1))>0))
           AND ($2::uuid IS NULL OR (c.created_at,c.id) >
                (SELECT prev.created_at,prev.id FROM moderation_cases prev WHERE prev.id=$2))
         ORDER BY c.created_at,c.id LIMIT $3`,
        [
          input.q,
          input.after ?? null,
          input.limit,
          reviewer.id,
          scopeParts(scope),
          scope,
        ],
      );
    }
    return this.db.rows(
      `SELECT c.*, coalesce(e.fields->>'title',l.title) AS title,
              coalesce(e.fields#>>'{address,formatted}',a.formatted) AS address
       FROM moderation_cases c
       JOIN listings l ON l.id=c.listing_id
       JOIN properties p ON p.id=l.property_id
       JOIN addresses a ON a.id=p.address_id
       LEFT JOIN listing_active_edits e ON c.active_edit_id=e.id
       WHERE c.state IN ('pending','pending_edit')
         AND ($1='' OR c.listing_id::text=lower($1) OR c.id::text=lower($1)
              OR strpos(lower(coalesce(e.fields->>'title',l.title)),lower($1))>0
              OR strpos(lower(e.fields#>>'{address,formatted}'),lower($1))>0
              OR strpos(lower(a.formatted),lower($1))>0)
         AND ($2::uuid IS NULL OR (c.created_at,c.id) >
              (SELECT prev.created_at,prev.id FROM moderation_cases prev WHERE prev.id=$2))
       ORDER BY c.created_at,c.id LIMIT $3`,
      [input.q, input.after ?? null, input.limit],
    );
  }
  private async verdict(
    listing: { id: string; version: number },
    scope: ReviewScope,
  ) {
    const snapshot = await this.trust.snapshot(listing.id);
    if (snapshot.version !== listing.version) return {};
    const [assessment] = await this.db.rows<{ findings: unknown }>(
      'SELECT findings FROM trust_assessments WHERE listing_id=$1 AND listing_version=$2 AND fact_hash=$3 AND rule_version=$4',
      [snapshot.id, snapshot.version, snapshot.factHash, RULE_VERSION],
    );
    const findings = visibleFindings(assessment?.findings, scope);
    return findings.length ? { findings } : {};
  }
  async materials(id: string, reviewer?: Actor) {
    if (reviewer) {
      const scope = readScope(reviewer);
      if (scope) {
        const [materials] = await this.db.rows(
          `SELECT c.id AS "caseId", c.listing_version AS "listingVersion", $4::text AS "reviewScope",
             true AS "canDecide",
             jsonb_build_object('id',l.id,'version',l.version,
               'title',CASE WHEN $4='photo' THEN '' ELSE l.title END,
               'description',CASE WHEN $4='photo' THEN '' ELSE l.description END)
               || CASE WHEN $4='both' THEN jsonb_build_object('price',l.price,'deal_type',l.deal_type)
                  ELSE '{}'::jsonb END AS listing,
             jsonb_build_object('attributes','{}'::jsonb,'address',
                 CASE WHEN $4='both' THEN a.formatted ELSE '' END) AS property,
             CASE WHEN $4='text' THEN '[]'::jsonb ELSE coalesce((
               SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'state',m.state,'rotation',m.rotation)
                 || ${privatePhotoHint}
                 ORDER BY (m.kind='photo') DESC,coalesce(m.manual_photo_position,m.feed_photo_position) NULLS LAST,m.created_at,m.id)
               FROM media m WHERE m.listing_id=l.id AND m.active_edit_discarded_at IS NULL
                 AND m.kind IN ('photo','floor_plan')
             ),'[]'::jsonb) END AS media
           FROM moderation_cases c JOIN listings l ON l.id=c.listing_id
           JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id
           WHERE c.id=$1 AND ${specialistCase('$2', '$3')}`,
          [parse(uuid, id), reviewer.id, scopeParts(scope), scope],
        );
        if (!materials) throw new NotFoundException();
        return {
          ...materials,
          ...(await this.verdict(materials.listing, scope)),
        };
      }
    }
    const [row] = await this.db.rows(
      `SELECT c.id AS "caseId",c.listing_version AS "listingVersion",(e.id IS NOT NULL) AS "activeEdit",
        EXISTS (SELECT 1 FROM users u
          WHERE u.id=$2 AND u.id<>l.seller_id AND u.active
          AND u.registration_approval_state='approved'
          AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
          AND (u.role='admin' OR EXISTS (SELECT 1 FROM staff_permission_grants g
            WHERE g.user_id=u.id AND g.permission='moderation.decide'))) AS "canDecide",
        jsonb_build_object('id',l.id,'title',coalesce(e.fields->>'title',l.title),
          'description',coalesce(e.fields->>'description',l.description),
          'price',coalesce((e.fields->>'price')::numeric,l.price),
          'deal_type',coalesce(e.fields->>'dealType',l.deal_type),'version',l.version) AS listing,
        l.terms AS "currentTerms",e.fields->'terms' AS "proposedTerms",
        e.fields->'externalMedia' AS "proposedExternalMedia",
        (SELECT jsonb_agg(t.message ORDER BY t.created_at) FROM support_tickets t WHERE t.moderation_case_id=c.id) AS complaints,
        jsonb_build_object('id',p.id,'category_code',p.category_code,
          'attributes',coalesce(e.fields->'attributes',p.attributes),
          'address',coalesce(e.fields#>>'{address,formatted}',a.formatted))
          || CASE WHEN e.fields ? 'address'
             THEN jsonb_build_object('originalAddress',a.formatted,'proposedAddress',e.fields->'address')
             ELSE '{}'::jsonb END AS property,
        coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',${reviewMediaKind},'state',m.state,
          'rotation',coalesce((e.fields #>> ARRAY['media','rotations',m.id::text])::integer,m.rotation))
          || ${privatePhotoHint}
          ORDER BY (${reviewMediaKind})='photo' DESC,coalesce((
            SELECT item.position FROM jsonb_array_elements_text(
              e.fields #> ARRAY['media',CASE WHEN (${reviewMediaKind})='photo' THEN 'photoIds' ELSE 'floorPlanIds' END]
            ) WITH ORDINALITY AS item(id,position) WHERE item.id=m.id::text
          ),m.manual_photo_position,m.feed_photo_position) NULLS LAST,m.created_at,m.id)
          FROM media m WHERE ${reviewMedia}),'[]'::jsonb) AS media
       FROM moderation_cases c JOIN listings l ON l.id=c.listing_id
       JOIN properties p ON p.id=l.property_id JOIN addresses a ON a.id=p.address_id
       LEFT JOIN listing_active_edits e ON c.active_edit_id=e.id
       WHERE c.id=$1 AND c.state IN ('pending','pending_edit') AND ${reviewableListing} AND c.listing_version=l.version`,
      [parse(uuid, id), reviewer?.id ?? null],
    );
    if (!row) throw new NotFoundException();
    const {
      currentTerms,
      proposedTerms,
      proposedExternalMedia,
      activeEdit,
      ...materials
    } = row;
    const terms = activeEdit
      ? listingTermsForWrite(
          currentTerms ?? undefined,
          proposedTerms ?? undefined,
          listingExternalMediaChanges.safeParse(proposedExternalMedia).data,
        )
      : (currentTerms ?? {});
    const { externalMedia, ...dealTerms } = terms;
    for (const key of [
      'commission',
      'commissionFixed',
      'commissionPayer',
      'commissionMode',
      'utilitiesIncluded',
      'utilitiesByMeter',
      'prepayment',
    ]) {
      if (
        !listingTermVisible(
          row.listing.deal_type,
          row.property.category_code,
          key,
        )
      )
        delete dealTerms[key];
    }
    if (
      !isRentalCommissionPayer(dealTerms.commissionPayer) ||
      Number(dealTerms.commissionFixed ?? dealTerms.commission ?? 0) <= 0
    )
      delete dealTerms.commissionPayer;
    for (const key of shortRentTimeKeys) {
      if (
        !listingTermVisible(
          row.listing.deal_type,
          row.property.category_code,
          key,
        ) ||
        !isShortRentTime(dealTerms[key])
      )
        delete dealTerms[key];
    }
    if (
      dealTerms.longRentDuration !== undefined &&
      !hasLongRentDurationScope(
        row.listing.deal_type,
        row.property.category_code,
      )
    )
      delete dealTerms.longRentDuration;
    return {
      ...materials,
      ...(!activeEdit && (await this.verdict(row.listing, 'both'))),
      ...(activeEdit && { activeEdit: true }),
      property: {
        ...row.property,
        attributes: publicRoomAttributes(
          row.property.attributes,
          row.property.category_code,
          row.listing.deal_type,
        ),
      },
      listing: {
        ...row.listing,
        ...(activeEdit && { terms: dealTerms }),
        externalMedia: readListingExternalMedia(externalMedia),
      },
    };
  }
  async materialImage(
    caseId: string,
    mediaId: string,
    variant: string,
    res: Response,
    reviewer: Actor,
  ) {
    const scope = readScope(reviewer);
    if (scope === 'text') throw new ForbiddenException();
    const [row] = await this.db.rows<{
      variants: Record<string, { key: string; mime: string }>;
    }>(
      `SELECT m.variants FROM moderation_cases c JOIN listings l ON l.id=c.listing_id
       LEFT JOIN listing_active_edits e ON c.active_edit_id=e.id
       JOIN media m ON ${reviewMedia} WHERE c.id=$1 AND m.id=$2
       AND c.state IN ('pending','pending_edit') AND ${reviewableListing} AND c.listing_version=l.version AND m.state='ready'
       ${scope ? `AND m.kind IN ('photo','floor_plan') AND ${specialistCase('$3', '$4')}` : ''}`,
      [
        parse(uuid, caseId),
        parse(uuid, mediaId),
        ...(scope ? [reviewer.id, scopeParts(scope)] : []),
      ],
    );
    const image =
      row?.variants[
        parse(z.enum(['thumb', 'small', 'large', 'avif']), variant)
      ];
    if (!image) throw new NotFoundException();
    res.setHeader('Content-Type', image.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(await this.storage.get(image.key));
  }
  private async authorizeDecision(
    sql: Sql,
    actor: Actor,
    caseId: string,
    approving: boolean,
  ) {
    // Lock hints only: the mutation still validates the current listing references.
    const [reference] = approving
      ? await this.db.rows<{ seller_id: string }>(
          'SELECT l.seller_id FROM moderation_cases c JOIN listings l ON l.id=c.listing_id WHERE c.id=$1',
          [caseId],
          sql,
        )
      : [];
    // Both reviewers and sellers may be staff. Use one deterministic order and
    // preserve FK KEY SHARE compatibility for audit/history/idempotency inserts.
    const userIds = [
      ...new Set([actor.id, ...(reference ? [reference.seller_id] : [])]),
    ].sort();
    const users = await this.db.rows<Actor & { active: boolean }>(
      'SELECT id,role,active,email_verified_at,phone_verified_at,registration_approval_state FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE',
      [userIds],
      sql,
    );
    const current = users.find((user) => user.id === actor.id);
    if (
      !current?.active ||
      current.role !== actor.role ||
      current.registration_approval_state !== 'approved'
    )
      throw new ForbiddenException('Staff access unavailable');
    verified(current);
    const [session] = await this.db.rows(
      'SELECT id FROM sessions WHERE id=$1 AND user_id=$2 FOR UPDATE',
      [actor.session_id, actor.id],
      sql,
    );
    if (!session) throw new ForbiddenException('Staff session unavailable');
    let scope: ReviewScope | undefined;
    if (current.role !== 'admin') {
      const grants = await this.db.rows<{ permission: string }>(
        `SELECT permission FROM staff_permission_grants WHERE user_id=$1
           AND permission IN ('moderation.decide','moderation.photo','moderation.text')
           ORDER BY permission FOR UPDATE`,
        [actor.id],
        sql,
      );
      const active = grants.map((g) => g.permission);
      // Do not reinterpret a queued photo decision as a text approval (or a
      // full publication) when an administrator edits grants during the wait.
      const requested = actor.grantedStaffPermissions;
      if (
        requested &&
        (requested.length !== active.length ||
          requested.some((grant) => !active.includes(grant)))
      )
        throw new ForbiddenException('Staff permissions changed');
      if (!active.includes('moderation.decide'))
        scope = specialistScope(active);
    }
    // Evaluate wall time only after all authorization locks have been acquired.
    const [validSession] = await this.db.rows(
      'SELECT id FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>clock_timestamp()',
      [actor.session_id, actor.id],
      sql,
    );
    if (!validSession)
      throw new ForbiddenException('Staff session unavailable');
    return { sellerId: reference?.seller_id, scope };
  }
  async decision(actor: Actor, id: string, body: unknown, key: unknown) {
    verified(actor);
    parse(uuid, id);
    const input = parse(
      z
        .object({
          decision: z.enum(['approve', 'reject']),
          reason: z.string().trim().min(3).max(2000),
          section: z
            .enum(['property', 'description', 'price', 'contacts', 'photos'])
            .optional(),
        })
        .strict(),
      body,
    );
    let authorizedSellerId: string | undefined;
    let reviewScope: ReviewScope | undefined;
    return this.idem.run(
      actor,
      `moderation:${id}`,
      key,
      input,
      async (sql) => {
        const [pending] = await this.db.rows<{
          listing_id: string;
          listing_version: number;
          state: string;
          complaint_review: boolean;
          active_edit_id: string | null;
        }>('SELECT * FROM moderation_cases WHERE id=$1', [id], sql);
        if (!pending) throw new NotFoundException();
        // A specialist is never authorized to inspect the publication state of
        // a complaint or an edit, even when that case has become stale.
        if (reviewScope && (pending.complaint_review || pending.active_edit_id))
          throw new ForbiddenException('Review outside assigned scope');
        const [reference] = await this.db.rows<Listing>(
          'SELECT * FROM listings WHERE id=$1',
          [pending.listing_id],
          sql,
        );
        if (
          !reference ||
          (input.decision === 'approve' &&
            reference.seller_id !== authorizedSellerId)
        )
          throw new ConflictException('Stale moderation case');
        const publicationSeller =
          input.decision === 'approve'
            ? await this.quotas.lockSeller(sql, reference.seller_id, true)
            : undefined;
        await sql.query('SELECT id FROM properties WHERE id=$1 FOR UPDATE', [
          reference!.property_id,
        ]);
        const [listing] = await this.db.rows<Listing>(
          'SELECT * FROM listings WHERE id=$1 FOR UPDATE',
          [pending.listing_id],
          sql,
        );
        const [current] = await this.db.rows<{ state: string }>(
          'SELECT state FROM moderation_cases WHERE id=$1 FOR UPDATE',
          [id],
          sql,
        );
        if (
          !current ||
          !listing ||
          listing.seller_id !== reference.seller_id ||
          listing.property_id !== reference.property_id ||
          current.state !==
            (pending.active_edit_id ? 'pending_edit' : 'pending') ||
          listing!.status !==
            (pending.complaint_review || pending.active_edit_id
              ? 'published'
              : 'moderation') ||
          listing!.version !== pending.listing_version
        )
          throw new ConflictException('Stale moderation case');
        if (listing!.seller_id === actor.id)
          throw new ForbiddenException('Cannot moderate own listing');
        if (reviewScope) {
          // Recheck the assignment under the case and listing locks. The sibling
          // reviewer can finish while this request is waiting for those locks.
          const [eligible] = await this.db.rows(
            `SELECT c.id FROM moderation_cases c JOIN listings l ON l.id=c.listing_id
              WHERE c.id=$1 AND ${specialistCase('$2', '$3')}`,
            [id, actor.id, scopeParts(reviewScope)],
            sql,
          );
          if (!eligible)
            throw new ForbiddenException('Review outside assigned scope');
          if (
            input.section &&
            !(
              (input.section === 'photos' && reviewScope !== 'text') ||
              (input.section === 'description' && reviewScope !== 'photo')
            )
          )
            throw new ForbiddenException('Section outside assigned scope');
          if (input.decision === 'approve') {
            if (reviewScope !== 'text') {
              const [ready] = await this.db.rows(
                `SELECT 1 FROM media m WHERE m.listing_id=$1 AND m.active_edit_discarded_at IS NULL
                   AND m.kind='photo' AND m.state='ready' LIMIT 1`,
                [listing.id],
                sql,
              );
              if (!ready) throw new ConflictException('No reviewable photos');
            }
            await sql.query(
              `INSERT INTO moderation_scope_approvals(case_id,listing_version,scope,reviewer_id,reason)
               SELECT $1,$2,part,$4,$5 FROM unnest($3::text[]) AS assigned(part)
               ON CONFLICT(case_id,listing_version,scope) DO NOTHING`,
              [
                id,
                listing.version,
                scopeParts(reviewScope),
                actor.id,
                input.reason,
              ],
            );
            const approvals = await this.db.rows<{ scope: 'photo' | 'text' }>(
              'SELECT scope FROM moderation_scope_approvals WHERE case_id=$1 AND listing_version=$2',
              [id, listing.version],
              sql,
            );
            const waitingFor = (['photo', 'text'] as const).find(
              (part) => !approvals.some((a) => a.scope === part),
            );
            await this.audit.record(
              sql,
              actor.id,
              'moderation.scope.approved',
              'moderation_case',
              id,
              {
                scope: reviewScope,
                reason: input.reason,
                listingVersion: listing.version,
                waitingFor,
              },
            );
            if (waitingFor) {
              // Never let the automatic worker publish a partially reviewed case.
              await sql.query(
                'UPDATE moderation_cases SET auto_checked_at=coalesce(auto_checked_at,now()) WHERE id=$1',
                [id],
              );
              return {
                listingId: listing.id,
                status: 'moderation',
                waitingFor,
              };
            }
          }
        }
        const status =
          input.decision === 'approve' || pending.active_edit_id
            ? 'published'
            : 'rejected';
        if (pending.active_edit_id) {
          await this.publications.decideActiveEdit(
            sql,
            pending.active_edit_id,
            actor,
            id,
            input.decision,
            input.reason,
          );
        } else if (input.decision === 'approve' && pending.complaint_review) {
          await this.audit.history(
            sql,
            actor.id,
            listing.id,
            'complaint.reviewed',
            { status: 'published' },
            { status: 'published', reason: input.reason, caseId: id },
          );
        } else if (input.decision === 'approve') {
          await this.publications.approveModerated(
            sql,
            listing,
            publicationSeller!,
            actor.id,
            id,
            input.reason,
          );
        } else {
          const [sellerActor] = await this.db.rows<Actor>(
            'SELECT id,role,email_verified_at,phone_verified_at,registration_approval_state FROM users WHERE id=$1 AND active',
            [listing!.seller_id],
            sql,
          );
          if (!sellerActor) throw new ConflictException('Seller inactive');
          await sql.query(
            "UPDATE listings SET status='rejected',version=version+1,updated_at=now() WHERE id=$1",
            [listing.id],
          );
          await this.audit.history(
            sql,
            actor.id,
            listing.id,
            'moderation.decided',
            { status: listing.status },
            {
              status,
              caseId: id,
              reason: input.reason,
              ...(input.section && { section: input.section }),
            },
          );
        }
        await sql.query(
          'UPDATE moderation_cases SET state=$2,reviewer_id=$3,reason=$4,resolved_at=now() WHERE id=$1',
          [
            id,
            input.decision === 'approve' ? 'approved' : 'rejected',
            actor.id,
            input.reason,
          ],
        );
        return { listingId: listing!.id, status };
      },
      async (sql) => {
        const authorization = await this.authorizeDecision(
          sql,
          actor,
          id,
          input.decision === 'approve',
        );
        authorizedSellerId = authorization.sellerId;
        reviewScope = authorization.scope;
      },
    );
  }
}
@AdminOnly()
@Controller('v1/admin')
export class AdminController {
  constructor(
    private readonly admin: Administration,
    private readonly registrations: RegistrationApprovals,
  ) {}
  @StaffPermissionOnly('registration.read')
  @Get('registration-approvals')
  registrationQueue(@Query('after') after?: string) {
    return this.registrations.queue(after);
  }
  @StaffPermissionOnly('registration.read')
  @Get('registration-approvals/:id')
  registrationDetail(@Param('id') id: string) {
    return this.registrations.detail(id);
  }
  @StaffPermissionOnly('registration.decide')
  @Post('registration-approvals/:id/decision')
  registrationDecision(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.registrations.decision(actor, id, body, key);
  }
  @Get('media-jobs') jobs() {
    return this.admin.mediaJobs();
  }
  @Post('media-jobs/:id/retry') retry(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.admin.retryMedia(actor, id, key);
  }
  @Get('organizations') organizations() {
    return this.admin.resources('organizations');
  }
  @Get('properties') properties() {
    return this.admin.resources('properties');
  }
  @Get('listings') listings() {
    return this.admin.resources('listings');
  }
  @Get('users') users(
    @Query('after') after?: string,
    @Query('staff') staff?: string,
    @Query('email') email?: string,
  ) {
    return this.admin.users(after, staff, email);
  }
  @Patch('users/:id') user(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.admin.user(actor, id, body);
  }
  @Get('users/:id/permissions') permissions(@Param('id') id: string) {
    return this.admin.permissions(id);
  }
  @Patch('users/:id/permissions') permission(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.admin.permission(actor, id, body);
  }
  @Patch('organizations/:id') organization(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.admin.organization(actor, id, body);
  }
  @Get('audit') audit(@Query() query: unknown) {
    return this.admin.auditLog(query);
  }
  @StaffPermissionOnly('moderation.read', 'moderation.photo', 'moderation.text')
  @Get('moderation')
  @Header('Cache-Control', 'private, no-store')
  cases(@Query() query: unknown, @CurrentActor() reviewer: Actor) {
    return this.admin.cases(query, reviewer);
  }
  @StaffPermissionOnly('moderation.read', 'moderation.photo', 'moderation.text')
  @Get('moderation/:id/materials')
  @Header('Cache-Control', 'private, no-store')
  materials(@CurrentActor() reviewer: Actor, @Param('id') id: string) {
    return this.admin.materials(id, reviewer);
  }
  @StaffPermissionOnly('moderation.read', 'moderation.photo', 'moderation.text')
  @Get('moderation/:id/media/:mediaId/:variant')
  materialImage(
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
    @Param('variant') variant: string,
    @Res() res: Response,
    @CurrentActor() reviewer: Actor,
  ) {
    return this.admin.materialImage(id, mediaId, variant, res, reviewer);
  }
  @StaffPermissionOnly(
    'moderation.decide',
    'moderation.photo',
    'moderation.text',
  )
  @Post('moderation/:id/decision')
  decision(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.admin.decision(actor, id, body, key);
  }
}
@Module({
  imports: [
    ListingPublicationModule,
    StorageModule,
    PublicationQuotaModule,
    TrustModule,
  ],
  controllers: [AdminController, AdminDirectorySearch, StaffOverviewController],
  providers: [
    Administration,
    RegistrationApprovals,
    Idempotency,
    StaffOverviewMetrics,
  ],
})
export class AdminModule {}
