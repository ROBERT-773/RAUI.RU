import {
  Injectable,
  Module,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Headers,
  Query,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { visibleProfessionals } from '../professional/public-profile-visibility';
import {
  Actor,
  CurrentActor,
  Idempotency,
  parse,
  seller,
  uuid,
} from '../../common/security';
import { Database, Sql } from '../database/database';
import { Audit, AuditModule } from '../audit/audit';
import {
  analyticsRetentionDays,
  analyticsUtcDay,
} from '../analytics/listing-metrics';
const invitationInput = z
  .object({ userId: uuid, role: z.enum(['admin', 'member']) })
  .strict();
export const organizationActivityInput = z
  .object({
    period: z.enum(['1', '7', '14', '30', '180', '365', 'all']).default('7'),
    offset: z.coerce.number().int().min(0).max(3650).default(0),
  })
  .strict()
  .refine(({ period, offset }) => period !== 'all' || offset === 0);

@Injectable()
export class Organizations {
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly idem: Idempotency,
  ) {}
  async permission(
    actor: Pick<Actor, 'id'> & Partial<Actor>,
    id: string,
    manage = false,
    sql: Sql = this.db.pool,
  ) {
    const organization = parse(uuid, id);
    if (sql === this.db.pool) {
      const [permission] = await this.db.rows<{
        kind: 'agency' | 'developer';
        role: string;
      }>(
        `SELECT o.kind,m.role FROM organizations o JOIN memberships m ON m.organization_id=o.id
         WHERE o.id=$1 AND o.active AND m.user_id=$2 AND m.active FOR SHARE OF o,m`,
        [organization, actor.id],
        sql,
      );
      if (
        !permission ||
        (manage && !['owner', 'admin'].includes(permission.role))
      )
        throw new ForbiddenException('Active organization membership required');
      return permission;
    }
    const [row] = await this.db.rows<{ kind: 'agency' | 'developer' }>(
      'SELECT kind FROM organizations WHERE id=$1 AND active FOR SHARE',
      [organization],
      sql,
    );
    const [membership] = row
      ? await this.db.rows<{ role: string }>(
          'SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2 AND active FOR SHARE',
          [organization, actor.id],
          sql,
        )
      : [];
    if (
      !row ||
      !membership ||
      (manage && !['owner', 'admin'].includes(membership.role))
    )
      throw new ForbiddenException('Active organization membership required');
    return { kind: row.kind, role: membership.role };
  }
  async create(actor: Actor, body: unknown, key: unknown) {
    seller(actor);
    const input = parse(
      z
        .object({
          name: z.string().trim().min(2).max(200),
          kind: z.enum(['agency', 'developer']),
        })
        .strict(),
      body,
    );
    if (
      !['agency', 'developer', 'admin'].includes(actor.role) ||
      (actor.role !== input.kind && actor.role !== 'admin')
    )
      throw new ForbiddenException('Matching professional role required');
    return this.idem.run(actor, 'org.create', key, input, async (sql) => {
      const [org] = await this.db.rows<{ id: string }>(
        'INSERT INTO organizations(name,kind,created_by) VALUES($1,$2,$3) RETURNING *',
        [input.name, input.kind, actor.id],
        sql,
      );
      await sql.query(
        "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
        [org!.id, actor.id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'organization.created',
        'organization',
        org!.id,
        input,
      );
      return org!;
    });
  }
  async mine(actor: Actor) {
    return this.db.rows(
      'SELECT o.*,m.role AS membership_role,m.active AS membership_active,p.public_inn, (SELECT count(*)::int FROM organization_offices f WHERE f.organization_id=o.id AND m.active AND o.active) AS office_count, (SELECT count(*)::int FROM memberships e WHERE e.organization_id=o.id AND e.active AND m.active AND o.active) AS employee_count FROM organizations o JOIN memberships m ON m.organization_id=o.id LEFT JOIN public_professional_profiles p ON p.agency_id=o.id WHERE m.user_id=$1 ORDER BY o.created_at DESC LIMIT 100',
      [actor.id],
    );
  }
  async rename(actor: Actor, id: string, body: unknown) {
    const { name } = parse(
      z.object({ name: z.string().trim().min(2).max(200) }).strict(),
      body,
    );
    return this.db.transaction(async (sql) => {
      await this.permission(actor, id, true, sql);
      const [row] = await this.db.rows(
        'UPDATE organizations SET name=$2 WHERE id=$1 RETURNING id,name',
        [id, name],
        sql,
      );
      return row;
    });
  }
  async workspace(actor: Actor, id: string) {
    return this.db.transaction(async (sql) => {
      await this.permission(actor, id, false, sql);
      const offices = await this.db.rows(
        'SELECT id,name,address FROM organization_offices WHERE organization_id=$1 ORDER BY name,address,id',
        [id],
        sql,
      );
      const [stats] = await this.db.rows(
        `SELECT
        (SELECT count(*)::int FROM memberships m WHERE m.organization_id=$1 AND m.active) AS employees,
        (SELECT count(*)::int FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=$1 AND m.active AND
          (u.role='agent' OR (u.role='agency' AND EXISTS (
              SELECT 1 ${visibleProfessionals} AND p.agent_id=m.user_id)))) AS agents,
        (SELECT count(*)::int FROM listings WHERE organization_id=$1 AND deleted_at IS NULL) AS listings,
        count(*) FILTER (WHERE e.kind='view')::int AS views,
        count(*) FILTER (WHERE e.kind='contact_reveal')::int AS reveals
        FROM analytics_events e JOIN listings l ON l.id=e.listing_id
        WHERE l.organization_id=$1 AND l.deleted_at IS NULL
          AND e.day BETWEEN ${analyticsUtcDay}-13 AND ${analyticsUtcDay}`,
        [id],
        sql,
      );
      return { offices, stats };
    });
  }
  async activity(actor: Actor, id: string, query: unknown) {
    const { period, offset } = parse(organizationActivityInput, query);
    const days = period === 'all' ? null : Number(period);
    return this.db.transaction(async (sql) => {
      await this.permission(actor, id, false, sql);
      const daily = await this.db.rows<{
        date: string;
        views: number | null;
        reveals: number | null;
        placements: number;
      }>(
        `WITH bounds AS (
           SELECT ${analyticsUtcDay} AS today, ${analyticsUtcDay}-$3::int AS last_day
         ), events AS (
           SELECT e.day, count(*) FILTER (WHERE e.kind='view')::int AS views,
                   count(*) FILTER (WHERE e.kind='contact_reveal')::int AS reveals
           FROM analytics_events e JOIN listings l ON l.id=e.listing_id
           CROSS JOIN bounds b
           WHERE l.organization_id=$1
             AND e.day BETWEEN greatest(b.today-$4::int, b.last_day-$2::int+1) AND b.last_day
           GROUP BY e.day
         ), publications AS (
           SELECT (h.created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS total
           FROM listing_history h JOIN listings l ON l.id=h.listing_id
           CROSS JOIN bounds b
           WHERE l.organization_id=$1
             AND h.event IN ('moderation.decided','professional.feed.published')
             AND h.after_data->>'status'='published'
             AND h.before_data->>'status' IS DISTINCT FROM 'published'
             AND ($2::int IS NULL OR h.created_at >= ((b.last_day-$2::int+1)::timestamp AT TIME ZONE 'UTC'))
             AND h.created_at < ((b.last_day+1)::timestamp AT TIME ZONE 'UTC')
           GROUP BY 1
         ), calendar AS (
           SELECT b.today, b.last_day - number AS day
           FROM bounds b CROSS JOIN LATERAL generate_series(0, $2::int-1) AS days(number)
           UNION ALL
           SELECT b.today, b.last_day - number
           FROM bounds b
           CROSS JOIN (SELECT min(day) AS day FROM (
             SELECT day FROM events UNION ALL SELECT day FROM publications
           ) tracked) first
           CROSS JOIN LATERAL generate_series(0, b.last_day-first.day) AS days(number)
           WHERE $2::int IS NULL
         )
         SELECT to_char(c.day,'YYYY-MM-DD') AS date,
           CASE WHEN c.day>=c.today-$4::int THEN coalesce(e.views,0) END AS views,
           CASE WHEN c.day>=c.today-$4::int THEN coalesce(e.reveals,0) END AS reveals,
           coalesce(p.total,0) AS placements
         FROM calendar c LEFT JOIN events e ON e.day=c.day LEFT JOIN publications p ON p.day=c.day
         ORDER BY c.day`,
        [id, days, offset, analyticsRetentionDays],
        sql,
      );
      return { daily, retentionDays: analyticsRetentionDays };
    });
  }
  async saveOffice(actor: Actor, id: string, body: unknown) {
    const input = parse(
      z
        .object({
          id: uuid.optional(),
          name: z.string().trim().min(1).max(120),
          address: z.string().trim().min(3).max(350),
        })
        .strict(),
      body,
    );
    return this.db.transaction(async (sql) => {
      await this.permission(actor, id, true, sql);
      const values = [id, input.name, input.address];
      const [row] = input.id
        ? await this.db.rows(
            'UPDATE organization_offices SET name=$2,address=$3 WHERE organization_id=$1 AND id=$4 RETURNING id,name,address',
            [...values, input.id],
            sql,
          )
        : await this.db.rows(
            'INSERT INTO organization_offices(organization_id,name,address) VALUES($1,$2,$3) ON CONFLICT(organization_id,name,address) DO UPDATE SET name=EXCLUDED.name RETURNING id,name,address',
            values,
            sql,
          );
      if (!row) throw new NotFoundException('Офис не найден');
      return row;
    });
  }
  async saveEmployee(
    actor: Actor,
    id: string,
    memberId: string,
    body: unknown,
  ) {
    const input = parse(
      z
        .object({
          firstName: z.string().trim().min(1).max(100),
          lastName: z.string().trim().min(1).max(100),
          phone: z
            .string()
            .trim()
            .regex(/^\+?[\d ()-]{7,25}$/)
            .refine(
              (v) =>
                v.replace(/\D/g, '').length >= 7 &&
                v.replace(/\D/g, '').length <= 15,
            ),
          email: z.email().max(254),
          officeId: uuid.nullable(),
        })
        .strict(),
      body,
    );
    const target = parse(uuid, memberId);
    return this.db.transaction(async (sql) => {
      const permission = await this.permission(
        actor,
        id,
        actor.id !== target,
        sql,
      );
      if (
        actor.id !== target &&
        permission.role !== 'owner' &&
        (await this.targetMembership(sql, id, target))?.role !== 'member'
      )
        throw new ForbiddenException('Недостаточно прав');
      if (
        input.officeId &&
        !(
          await this.db.rows(
            'SELECT id FROM organization_offices WHERE organization_id=$1 AND id=$2',
            [id, input.officeId],
            sql,
          )
        ).length
      )
        throw new NotFoundException('Офис не найден');
      const result = await sql.query(
        'UPDATE memberships SET first_name=$3,last_name=$4,work_phone=$5,work_email=$6,office_id=$7 WHERE organization_id=$1 AND user_id=$2 AND active RETURNING user_id',
        [
          id,
          target,
          input.firstName,
          input.lastName,
          input.phone,
          input.email,
          input.officeId,
        ],
      );
      if (!result.rowCount) throw new NotFoundException('Сотрудник не найден');
      return { saved: true };
    });
  }
  async members(actor: Actor, id: string) {
    return this.db.transaction(async (sql) => {
      await this.permission(actor, id, false, sql);
      return this.db.rows(
        'SELECT m.user_id,m.role,m.active,u.display_name,m.first_name,m.last_name,m.work_phone,m.work_email,m.office_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE organization_id=$1 ORDER BY m.created_at,m.user_id',
        [id],
        sql,
      );
    });
  }
  private async lockOrganization(sql: Sql, id: string) {
    await sql.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [
      parse(uuid, id),
    ]);
  }
  private async targetMembership(sql: Sql, orgId: string, userId: string) {
    const [target] = await this.db.rows<{ role: string; active: boolean }>(
      'SELECT role,active FROM memberships WHERE organization_id=$1 AND user_id=$2 FOR UPDATE',
      [orgId, userId],
      sql,
    );
    return target;
  }
  private checkRole(
    managerRole: string,
    newRole: string,
    target?: { role: string },
  ) {
    if (
      target?.role === 'owner' ||
      (managerRole === 'admin' &&
        (newRole === 'admin' || target?.role === 'admin'))
    )
      throw new ForbiddenException('Only owner may manage administrators');
  }
  private async requireVerifiedUser(sql: Sql, id: string) {
    const [user] = await this.db.rows(
      'SELECT id FROM users WHERE id=$1 AND active AND email_verified_at IS NOT NULL AND phone_verified_at IS NOT NULL FOR SHARE',
      [id],
      sql,
    );
    if (!user) throw new NotFoundException('Verified user required');
  }
  async requireAgencyInvitationManager(
    actor: Actor,
    id: string,
    role: 'admin' | 'member',
    sql: Sql,
  ) {
    await this.lockOrganization(sql, id);
    const manager = await this.permission(actor, id, true, sql);
    if (manager.kind !== 'agency') throw new ForbiddenException();
    this.checkRole(manager.role, role);
  }
  async assignInvitedMembership(
    actor: Actor,
    organizationId: string,
    invitationId: string,
    inviterId: string,
    role: 'admin' | 'member',
    sql: Sql,
  ) {
    const [sender] = await this.db.rows(
      'SELECT id FROM users WHERE id=$1 AND active FOR SHARE',
      [inviterId],
      sql,
    );
    if (!sender)
      throw new ForbiddenException('Inviting manager is unavailable');
    const manager = await this.permission(
      { id: inviterId },
      organizationId,
      true,
      sql,
    );
    const member = await this.targetMembership(sql, organizationId, actor.id);
    this.checkRole(manager.role, role, member);
    if (member?.active) throw new ConflictException('Already a member');
    await this.requireVerifiedUser(sql, actor.id);
    await sql.query(
      'INSERT INTO memberships(organization_id,user_id,role,active) VALUES($1,$2,$3,true) ON CONFLICT(organization_id,user_id) DO UPDATE SET role=$3,active=true',
      [organizationId, actor.id, role],
    );
    if (member)
      await this.revokePartnerClients(
        sql,
        actor.id,
        organizationId,
        actor.id,
        'membership_reconfigured',
      );
    await this.audit.record(
      sql,
      actor.id,
      'membership.changed',
      'organization',
      organizationId,
      { userId: actor.id, role, active: true, invitationId },
    );
  }
  async invite(actor: Actor, id: string, body: unknown) {
    const { userId, role } = parse(invitationInput, body);
    if (userId === actor.id)
      throw new ForbiddenException('Cannot invite yourself');
    return this.db.transaction(async (sql) => {
      await this.lockOrganization(sql, id);
      const manager = await this.permission(actor, id, true, sql);
      const target = await this.targetMembership(sql, id, userId);
      this.checkRole(manager.role, role, target);
      if (target?.active) throw new ConflictException('Already a member');
      await this.requireVerifiedUser(sql, userId);
      const [pending] = await this.db.rows<{ id: string; role: string }>(
        "SELECT id,role FROM organization_invitations WHERE organization_id=$1 AND user_id=$2 AND status='pending'",
        [id, userId],
        sql,
      );
      if (pending) {
        if (pending.role !== role)
          throw new ConflictException(
            'Revoke the pending invitation before changing its role',
          );
        return { id: pending.id, status: 'pending' };
      }
      const [invitation] = await this.db.rows<{ id: string }>(
        'INSERT INTO organization_invitations(organization_id,user_id,invited_by,role) VALUES($1,$2,$3,$4) RETURNING id',
        [id, userId, actor.id, role],
        sql,
      );
      await this.audit.record(
        sql,
        actor.id,
        'organization.invitation.created',
        'organization_invitation',
        invitation!.id,
        { organizationId: id, role },
      );
      return { id: invitation!.id, status: 'pending' };
    });
  }
  async invitations(actor: Actor, id: string | undefined, before?: string) {
    const cursor = before === undefined ? null : parse(uuid, before);
    const forManager = id !== undefined;
    // Both lists restrict the anchor and all returned records to their authenticated scope.
    const scope = forManager ? 'organization_id' : 'user_id';
    const key = forManager ? parse(uuid, id) : actor.id;
    return this.db.transaction(async (sql) => {
      if (forManager) await this.permission(actor, key, true, sql);
      const rows = await this.db.rows<{
        id: string;
        userId: string;
        organizationId: string;
        organizationName: string;
        role: string;
        createdAt: Date;
      }>(
        `SELECT i.id, i.organization_id AS "organizationId", o.name AS "organizationName",
             i.user_id AS "userId", i.role, i.created_at AS "createdAt"
           FROM organization_invitations i JOIN organizations o ON o.id=i.organization_id AND o.active
           WHERE i.${scope}=$1 AND i.status='pending' AND
             ($2::uuid IS NULL OR (i.created_at,i.id)<(SELECT a.created_at,a.id FROM organization_invitations a WHERE a.id=$2 AND a.${scope}=$1))
           ORDER BY i.created_at DESC,i.id DESC LIMIT 26`,
        [key, cursor],
        sql,
      );
      const items = rows.slice(0, 25);
      return { items, nextCursor: rows.length > 25 ? items[24]!.id : null };
    });
  }
  async decideInvitation(
    actor: Actor,
    invitationId: string,
    status: 'accepted' | 'declined' | 'revoked',
    organizationId?: string,
  ) {
    const inviteId = parse(uuid, invitationId);
    return this.db.transaction(async (sql) => {
      const revoking = status === 'revoked';
      const key = revoking ? parse(uuid, organizationId) : actor.id;
      const condition = revoking ? 'organization_id' : 'user_id';
      const [found] = await this.db.rows<{ organization_id: string }>(
        `SELECT organization_id FROM organization_invitations WHERE id=$1 AND ${condition}=$2`,
        [inviteId, key],
        sql,
      );
      if (!found) throw new NotFoundException('Invitation not found');
      const org = found.organization_id;
      await this.lockOrganization(sql, org);
      const [invite] = await this.db.rows<{
        invited_by: string;
        user_id: string;
        role: 'admin' | 'member';
        status: string;
      }>(
        'SELECT invited_by,user_id,role,status FROM organization_invitations WHERE id=$1 FOR UPDATE',
        [inviteId],
        sql,
      );
      if (!invite) throw new NotFoundException('Invitation not found');
      if (revoking) {
        const manager = await this.permission(actor, org, true, sql);
        this.checkRole(manager.role, invite.role);
      }
      if (invite.status === status) return { status };
      if (invite.status !== 'pending')
        throw new ConflictException('Invitation is closed');
      if (status === 'accepted') {
        await this.assignInvitedMembership(
          actor,
          org,
          inviteId,
          invite.invited_by,
          invite.role,
          sql,
        );
      }
      await sql.query(
        'UPDATE organization_invitations SET status=$2, decided_at=now() WHERE id=$1',
        [inviteId, status],
      );
      await this.audit.record(
        sql,
        actor.id,
        'organization.invitation.' + status,
        'organization_invitation',
        inviteId,
        { organizationId: org },
      );
      return { status };
    });
  }
  private async revokePartnerClients(
    sql: Sql,
    actorId: string,
    id: string,
    userId: string,
    reason: string,
  ) {
    const revoked = await sql.query<{ id: string }>(
      'UPDATE partner_clients SET active=false WHERE organization_id=$1 AND created_by=$2 AND active RETURNING id',
      [id, userId],
    );
    for (const client of revoked.rows)
      await this.audit.record(
        sql,
        actorId,
        'partner.client.revoked',
        'partner_client',
        client.id,
        { reason, organizationId: id, userId },
      );
  }
  async setMember(actor: Actor, id: string, body: unknown) {
    const input = parse(
      z
        .object({
          userId: uuid,
          role: z.enum(['admin', 'member']),
          active: z.boolean(),
        })
        .strict(),
      body,
    );
    if (input.userId === actor.id)
      throw new ForbiddenException('Cannot alter own membership');
    return this.db.transaction(async (sql) => {
      await this.lockOrganization(sql, id);
      const permission = await this.permission(actor, id, true, sql);
      const target = await this.targetMembership(sql, id, input.userId);
      this.checkRole(permission.role, input.role, target);
      if (!input.active && !target)
        throw new NotFoundException('Membership required');
      let effective = input;
      if (input.active) {
        await this.requireVerifiedUser(sql, input.userId);
        if (!target?.active)
          throw new ConflictException(
            'Invitation and recipient acceptance required',
          );
        await sql.query(
          'UPDATE memberships SET role=$3 WHERE organization_id=$1 AND user_id=$2',
          [id, input.userId, input.role],
        );
      } else {
        effective = { ...input, role: target!.role as 'admin' | 'member' };
        await sql.query(
          'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
          [id, input.userId],
        );
        // An unsubmitted revision occupies the only editor slot for its listing.
        // Retiring it lets current members edit, and the media worker clears staged uploads.
        await sql.query(
          `UPDATE listing_active_edits e
           SET state='cancelled',version=e.version+1,updated_at=statement_timestamp()
           FROM listings l WHERE l.id=e.listing_id AND l.organization_id=$1
             AND e.actor_id=$2 AND e.state='draft'`,
          [id, input.userId],
        );
      }
      const revocationReason = !input.active
        ? 'membership_offboarded'
        : target && (!target.active || target.role !== input.role)
          ? target.role === 'admin' && input.role === 'member'
            ? 'membership_privilege_removed'
            : 'membership_reconfigured'
          : undefined;
      if (revocationReason) {
        await this.revokePartnerClients(
          sql,
          actor.id,
          id,
          input.userId,
          revocationReason,
        );
        // Invitations from a former manager cannot become valid again after reactivation.
        if (
          !input.active ||
          (target?.role === 'admin' && input.role === 'member')
        ) {
          await sql.query(
            "UPDATE organization_invitations SET status='revoked',decided_at=now() WHERE organization_id=$1 AND status='pending' AND (invited_by=$2 OR (user_id=$2 AND $3::boolean))",
            [id, input.userId, !input.active],
          );
          if (permission.kind === 'agency')
            await sql.query(
              `UPDATE organization_email_invitations SET status='revoked',decided_at=now()
               WHERE organization_id=$1 AND status='pending' AND
                 (invited_by=$2 OR ($3::boolean AND email=(SELECT lower(email) FROM users WHERE id=$2)))`,
              [id, input.userId, !input.active],
            );
        }
      }
      await this.audit.record(
        sql,
        actor.id,
        'membership.changed',
        'organization',
        id,
        effective,
      );
      return effective;
    });
  }
}
@Controller('v1/organizations')
export class OrganizationController {
  constructor(private readonly organizations: Organizations) {}
  @Post() create(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return this.organizations.create(actor, body, key);
  }
  @Get() mine(@CurrentActor() actor: Actor) {
    return this.organizations.mine(actor);
  }
  @Get(':id/invitations') listInvitations(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Query('before') before?: string,
  ) {
    return this.organizations.invitations(actor, id, before);
  }
  @Post(':id/invitations') invite(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organizations.invite(actor, id, body);
  }
  @Post(':id/invitations/:invitationId/revoke') revoke(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.organizations.decideInvitation(
      actor,
      invitationId,
      'revoked',
      id,
    );
  }
  @Patch(':id/name') rename(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organizations.rename(actor, id, body);
  }
  @Get(':id/workspace') workspace(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.organizations.workspace(actor, id);
  }
  @Get(':id/activity') activity(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return this.organizations.activity(actor, id, query);
  }
  @Patch(':id/offices') saveOffice(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organizations.saveOffice(actor, id, body);
  }
  @Patch(':id/members/:memberId/profile') saveEmployee(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('memberId') member: string,
    @Body() body: unknown,
  ) {
    return this.organizations.saveEmployee(actor, id, member, body);
  }
  @Get(':id/members') members(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.organizations.members(actor, id);
  }
  @Patch(':id/members') member(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.organizations.setMember(actor, id, body);
  }
}
@Controller('v1/me/organization-invitations')
export class InvitationInboxController {
  constructor(private readonly organizations: Organizations) {}
  @Get() inbox(@CurrentActor() actor: Actor, @Query('before') before?: string) {
    return this.organizations.invitations(actor, undefined, before);
  }
  @Post(':invitationId/accept') accept(
    @CurrentActor() actor: Actor,
    @Param('invitationId') id: string,
  ) {
    return this.organizations.decideInvitation(actor, id, 'accepted');
  }
  @Post(':invitationId/decline') decline(
    @CurrentActor() actor: Actor,
    @Param('invitationId') id: string,
  ) {
    return this.organizations.decideInvitation(actor, id, 'declined');
  }
}
@Module({
  imports: [AuditModule],
  controllers: [OrganizationController, InvitationInboxController],
  providers: [Organizations, Idempotency],
  exports: [Organizations],
})
export class OrganizationsModule {}
