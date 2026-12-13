import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { appendFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  Actor,
  CurrentActor,
  Public,
  hash,
  parse,
  passwordHash,
  token,
  uuid,
} from '../../common/security';
import { isProduction, loadConfig } from '../../config';
import { Audit, AuditModule } from '../audit/audit';
import { AuthModule, AuthService, registerSchema } from '../auth/auth';
import { sendOrganizationInvitationSmtp } from '../auth/reset-smtp';
import { Database } from '../database/database';
import { Organizations, OrganizationsModule } from './organizations';

const role = z.enum(['admin', 'member']);
type Role = z.infer<typeof role>;
export const emailInvitationInput = z.strictObject({
  email: z
    .string()
    .trim()
    .pipe(z.email().max(254))
    .transform((email) => email.toLowerCase()),
  role,
});
export const emailInvitationToken = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const emailInvitationRegistration = emailInvitationToken.extend(
  registerSchema.pick({ displayName: true, password: true, acceptance: true })
    .shape,
);
export const emailInvitationStatus = z.strictObject({
  id: z.uuid(),
  status: z.enum(['pending', 'accepted', 'revoked']),
});
export const emailInvitationPreview = z.strictObject({
  organizationName: z.string(),
  role,
  needsPhone: z.boolean(),
  canAccept: z.boolean(),
  accepted: z.boolean(),
});
export const emailInvitationValidation = z.strictObject({ valid: z.boolean() });
export const emailInvitationList = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      email: z.email(),
      role,
      expiresAt: z.iso.datetime(),
      awaitingPhone: z.boolean(),
    }),
  ),
});
type Message = { destination: string; organizationName: string; token: string };

@Injectable()
export class InvitationMailer {
  available() {
    const config = loadConfig();
    return config.RESET_SMTP_ENABLED === 'true' || !isProduction(config);
  }

  async send(message: Message) {
    const config = loadConfig();
    if (config.RESET_SMTP_ENABLED === 'true') {
      await sendOrganizationInvitationSmtp(message, {
        WEB_ORIGIN: config.WEB_ORIGIN,
        RESET_SMTP_PASSWORD: config.RESET_SMTP_PASSWORD!,
      });
      return;
    }
    if (isProduction(config)) throw unavailable();
    const directory = resolve(config.LOCAL_PRIVATE_DIR, 'verification');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await appendFile(
      resolve(directory, 'messages.jsonl'),
      JSON.stringify({ ...message, purpose: 'organization_email_invitation' }) +
        '\n',
      { mode: 0o600 },
    );
  }
}

const unavailable = () =>
  new ServiceUnavailableException('Invitation delivery unavailable');
const missing = () =>
  new NotFoundException('Invitation is unavailable for this account');

const eligibleSender = `EXISTS (
  SELECT 1 FROM memberships m JOIN users sender ON sender.id=m.user_id AND sender.active
    AND sender.registration_approval_state='approved'
  WHERE m.organization_id=i.organization_id AND m.user_id=i.invited_by AND m.active
    AND (m.role='owner' OR (m.role='admin' AND i.role='member'))
)`;
// Reissuing an expired or revoked invite to the same address lets an employee resume onboarding.
const invitedSignup = `(i.onboarding_user_id IS NOT DISTINCT FROM u.id OR EXISTS (
  SELECT 1 FROM organization_email_invitations original
  WHERE original.onboarding_user_id=u.id AND original.organization_id=i.organization_id
    AND original.email=i.email AND (original.status='revoked' OR original.expires_at<=clock_timestamp())
))`;
const verifiedPhone = `(u.phone_verified_at IS NOT NULL AND (NOT ${invitedSignup} OR EXISTS (
  SELECT 1 FROM phone_otp_challenges challenge
  WHERE challenge.user_id=u.id AND challenge.destination=u.phone AND challenge.used_at>=u.created_at
)))`;

@Injectable()
export class OrganizationEmailInvitations {
  constructor(
    private readonly db: Database,
    private readonly organizations: Organizations,
    private readonly audit: Audit,
    private readonly mailer: InvitationMailer,
    private readonly auth: AuthService,
  ) {}

  async send(actor: Actor, rawId: string, body: unknown) {
    const id = parse(uuid, rawId);
    const { email, role: assignedRole } = parse(emailInvitationInput, body);
    if (!this.mailer.available()) throw unavailable();
    const secret = token();
    const invitation = await this.db.transaction(async (sql) => {
      await sql.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('raui:org-email-invite:' || $1,0))",
        [actor.id],
      );
      await this.organizations.requireAgencyInvitationManager(
        actor,
        id,
        assignedRole,
        sql,
      );
      const [addressUnavailable] = await this.db.rows(
        `SELECT 1 FROM users u WHERE u.email=$2 AND (u.id=$3 OR EXISTS (
           SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.organization_id=$1 AND m.active))`,
        [id, email, actor.id],
        sql,
      );
      if (addressUnavailable)
        throw new ConflictException('This address already has access');
      const [recent] = await this.db.rows<{ total: number }>(
        `SELECT count(*)::int AS total FROM organization_email_invitations
         WHERE invited_by=$1 AND created_at>=clock_timestamp()-interval '1 hour'`,
        [actor.id],
        sql,
      );
      if (recent!.total >= 15)
        throw new ConflictException('Invitation limit reached');
      await sql.query(
        `UPDATE organization_email_invitations SET status='revoked',decided_at=now()
         WHERE organization_id=$1 AND email=$2 AND status='pending' AND expires_at<=clock_timestamp()`,
        [id, email],
      );
      const [row] = await this.db.rows<{
        id: string;
        organizationName: string;
      }>(
        `WITH invite AS (
           INSERT INTO organization_email_invitations(organization_id,email,invited_by,role,token_hash,expires_at)
           VALUES($1,$2,$3,$4,$5,statement_timestamp()+interval '48 hours')
           ON CONFLICT(organization_id,email) WHERE status='pending' DO NOTHING RETURNING id
         ) SELECT invite.id, organizations.name AS "organizationName"
         FROM invite JOIN organizations ON organizations.id=$1`,
        [id, email, actor.id, assignedRole, hash(secret)],
        sql,
      );
      if (!row)
        throw new ConflictException(
          'An invitation for this address is already pending',
        );
      await this.audit.record(
        sql,
        actor.id,
        'organization.email_invitation.created',
        'organization_email_invitation',
        row.id,
        { organizationId: id, role: assignedRole },
      );
      return row;
    });
    try {
      await this.mailer.send({
        destination: email,
        organizationName: invitation.organizationName,
        token: secret,
      });
    } catch {
      await this.db.pool.query(
        "UPDATE organization_email_invitations SET status='revoked',decided_at=now() WHERE id=$1 AND status='pending'",
        [invitation.id],
      );
      throw unavailable();
    }
    return { id: invitation.id, status: 'pending' as const };
  }

  async list(actor: Actor, rawId: string) {
    const id = parse(uuid, rawId);
    return this.db.transaction(async (sql) => {
      const manager = await this.organizations.permission(actor, id, true, sql);
      if (manager.kind !== 'agency') throw new ForbiddenException();
      const items = await this.db.rows<{
        id: string;
        email: string;
        role: Role;
        expiresAt: Date;
        awaitingPhone: boolean;
      }>(
        `SELECT id,email,role,expires_at AS "expiresAt",onboarding_user_id IS NOT NULL AS "awaitingPhone"
         FROM organization_email_invitations
         WHERE organization_id=$1 AND status='pending' AND expires_at>clock_timestamp()
         ORDER BY created_at DESC,id DESC LIMIT 50`,
        [id],
        sql,
      );
      return { items };
    });
  }

  async revoke(actor: Actor, rawId: string, rawInviteId: string) {
    const id = parse(uuid, rawId);
    const inviteId = parse(uuid, rawInviteId);
    return this.db.transaction(async (sql) => {
      await this.organizations.requireAgencyInvitationManager(
        actor,
        id,
        'member',
        sql,
      );
      const [invite] = await this.db.rows<{ role: Role; status: string }>(
        'SELECT role,status FROM organization_email_invitations WHERE id=$1 AND organization_id=$2 FOR UPDATE',
        [inviteId, id],
        sql,
      );
      if (!invite) throw missing();
      if (invite.role === 'admin')
        await this.organizations.requireAgencyInvitationManager(
          actor,
          id,
          'admin',
          sql,
        );
      if (invite.status === 'accepted')
        throw new ConflictException('Invitation already accepted');
      if (invite.status === 'pending') {
        await sql.query(
          "UPDATE organization_email_invitations SET status='revoked',decided_at=now() WHERE id=$1",
          [inviteId],
        );
        await this.audit.record(
          sql,
          actor.id,
          'organization.email_invitation.revoked',
          'organization_email_invitation',
          inviteId,
          { organizationId: id },
        );
      }
      return { id: inviteId, status: 'revoked' as const };
    });
  }

  async preview(actor: Actor, body: unknown) {
    const digest = hash(parse(emailInvitationToken, body).token);
    const [invite] = await this.db.rows<z.infer<typeof emailInvitationPreview>>(
      `SELECT o.name AS "organizationName", i.role, NOT ${verifiedPhone} AS "needsPhone",
              (u.registration_approval_state='approved' OR ${invitedSignup}) AS "canAccept",
              i.status='accepted' AS accepted
       FROM organization_email_invitations i
       JOIN users u ON u.id=$2 AND u.active AND lower(u.email)=i.email AND u.email_verified_at IS NOT NULL
       JOIN organizations o ON o.id=i.organization_id AND o.active
       WHERE i.token_hash=$1 AND ((i.status='pending' AND i.expires_at>clock_timestamp()
         AND ${eligibleSender}) OR i.accepted_by=$2)`,
      [digest, actor.id],
    );
    if (!invite) throw missing();
    return invite;
  }

  async validate(body: unknown) {
    const digest = hash(parse(emailInvitationToken, body).token);
    const [result] = await this.db.rows<{ valid: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM organization_email_invitations i
         JOIN organizations o ON o.id=i.organization_id AND o.active AND o.kind='agency'
         WHERE i.token_hash=$1 AND i.status='pending' AND i.expires_at>clock_timestamp()
           AND ${eligibleSender}
       ) AS valid`,
      [digest],
    );
    return { valid: result?.valid === true };
  }

  async register(body: unknown, res: Response) {
    const {
      token: secret,
      password,
      ...registration
    } = parse(emailInvitationRegistration, body);
    const digest = hash(secret);
    const [organization] = await this.db.rows<{ id: string }>(
      `SELECT i.organization_id AS id FROM organization_email_invitations i
       WHERE i.token_hash=$1 AND i.status='pending' AND i.expires_at>clock_timestamp()
         AND ${eligibleSender}`,
      [digest],
    );
    if (!organization) throw missing();
    const encoded = await passwordHash(password);
    const session = await this.db.transaction(async (sql) => {
      await sql.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [
        organization.id,
      ]);
      const [invitation] = await this.db.rows<{
        id: string;
        email: string;
        onboarding_user_id: string | null;
      }>(
        `SELECT i.id,i.email,i.onboarding_user_id FROM organization_email_invitations i
         JOIN organizations o ON o.id=i.organization_id AND o.active AND o.kind='agency'
         WHERE i.token_hash=$1 AND i.status='pending' AND i.expires_at>clock_timestamp()
           AND ${eligibleSender} FOR UPDATE OF i`,
        [digest],
        sql,
      );
      if (!invitation) throw missing();
      if (invitation.onboarding_user_id)
        throw new ConflictException('Sign in to continue the invitation');
      const user = await this.auth.createPendingUser(
        sql,
        { ...registration, email: invitation.email, role: 'agent' },
        encoded,
      );
      await sql.query(
        'UPDATE users SET email_verified_at=clock_timestamp() WHERE id=$1',
        [user.id],
      );
      await sql.query(
        'UPDATE organization_email_invitations SET onboarding_user_id=$2 WHERE id=$1',
        [invitation.id, user.id],
      );
      await this.audit.record(
        sql,
        user.id,
        'organization.email_invitation.registered',
        'organization_email_invitation',
        invitation.id,
        { organizationId: organization.id },
      );
      return this.auth.issueSession(sql, user.id, res.req);
    });
    return this.auth.respondSession(res, session);
  }

  async accept(actor: Actor, body: unknown) {
    const digest = hash(parse(emailInvitationToken, body).token);
    return this.db.transaction(async (sql) => {
      const [found] = await this.db.rows<{
        id: string;
        organizationId: string;
      }>(
        `SELECT i.id,i.organization_id AS "organizationId" FROM organization_email_invitations i
         JOIN users u ON u.id=$2 AND u.active AND lower(u.email)=i.email AND u.email_verified_at IS NOT NULL
         WHERE i.token_hash=$1`,
        [digest, actor.id],
        sql,
      );
      if (!found) throw missing();
      await sql.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [
        found.organizationId,
      ]);
      const [invite] = await this.db.rows<{
        role: Role;
        inviterId: string;
        accepted: boolean;
        verified: boolean;
        invitedSignup: boolean;
        approved: boolean;
      }>(
        `SELECT i.role,i.invited_by AS "inviterId",i.status='accepted' AS accepted,
                ${verifiedPhone} AS verified,${invitedSignup} AS "invitedSignup",
                u.registration_approval_state='approved' AS approved
         FROM organization_email_invitations i
         JOIN users u ON u.id=$2 AND u.active AND lower(u.email)=i.email AND u.email_verified_at IS NOT NULL
         WHERE i.id=$1 AND ((i.status='pending' AND i.expires_at>clock_timestamp()
           AND ${eligibleSender}) OR i.accepted_by=$2)
         FOR UPDATE OF i,u`,
        [found.id, actor.id],
        sql,
      );
      if (!invite) throw missing();
      if (!invite.verified)
        throw new ForbiddenException('SMS phone verification required');
      if (!invite.approved && !invite.invitedSignup)
        throw new ForbiddenException('Registration approval required');
      if (!invite.accepted) {
        await this.organizations.assignInvitedMembership(
          actor,
          found.organizationId,
          found.id,
          invite.inviterId,
          invite.role,
          sql,
        );
        if (!invite.approved) {
          const [approval] = await this.db.rows<{ approved: boolean }>(
            'SELECT approve_registration_by_email($1) AS approved',
            [actor.id],
            sql,
          );
          if (!approval?.approved)
            throw new ForbiddenException('Registration approval unavailable');
        }
        await sql.query(
          "UPDATE organization_email_invitations SET status='accepted',accepted_by=$2,decided_at=now() WHERE id=$1",
          [found.id, actor.id],
        );
        await this.audit.record(
          sql,
          actor.id,
          'organization.email_invitation.accepted',
          'organization_email_invitation',
          found.id,
          { organizationId: found.organizationId },
        );
      }
      return { id: found.id, status: 'accepted' as const };
    });
  }
}

@Controller('v1/organizations/:id/email-invitations')
export class OrganizationEmailInvitationOutboxController {
  constructor(private readonly invitations: OrganizationEmailInvitations) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.invitations.list(actor, id);
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  send(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.invitations.send(actor, id, body);
  }
  @Post(':invitationId/revoke')
  @Header('Cache-Control', 'private, no-store')
  revoke(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('invitationId') inviteId: string,
  ) {
    return this.invitations.revoke(actor, id, inviteId);
  }
}

@Controller('v1/me/organization-email-invitations')
export class OrganizationEmailInvitationInboxController {
  constructor(private readonly invitations: OrganizationEmailInvitations) {}
  @Post('preview')
  @Header('Cache-Control', 'private, no-store')
  preview(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.invitations.preview(actor, body);
  }
  @Post('accept')
  @Header('Cache-Control', 'private, no-store')
  accept(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.invitations.accept(actor, body);
  }
}

@Controller('v1/auth/organization-email-invitations')
export class OrganizationEmailInvitationValidationController {
  constructor(private readonly invitations: OrganizationEmailInvitations) {}
  @Post('validate')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  validate(@Body() body: unknown) {
    return this.invitations.validate(body);
  }
  @Post('register')
  @Public()
  @Header('Cache-Control', 'private, no-store')
  register(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.invitations.register(body, res);
  }
}

@Module({
  imports: [OrganizationsModule, AuditModule, AuthModule],
  providers: [OrganizationEmailInvitations, InvitationMailer],
  controllers: [
    OrganizationEmailInvitationOutboxController,
    OrganizationEmailInvitationInboxController,
    OrganizationEmailInvitationValidationController,
  ],
})
export class OrganizationEmailInvitationsModule {}
