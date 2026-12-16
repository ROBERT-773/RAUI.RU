import type { UserRole } from '@raui/types/core';
import {
  BadRequestException,
  HttpException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  CanActivate,
  ExecutionContext,
  SetMetadata,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
import { Database, Sql } from '../modules/database/database';
import { loadConfig } from '../config';
import { headerNames, normalizeIp, verifyIdentity } from '@raui/config/ingress';
import { isProduction } from '../config';
import { LAUNCH_INTEREST_LIMIT } from '../modules/product/launch-interest-contract';
import { isPrismRoute, PrismLimits } from '../modules/prism/limits';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  documentsAcceptedSql,
  registrationDocumentVersions,
} from '../modules/auth/registration-acceptance';
export type Role = UserRole;
export interface Actor {
  id: string;
  role: Role;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  listing_contact_ready?: boolean;
  session_id: string;
  /** Issued by a dedicated staff login, never inferred from a client header. */
  staffSession?: boolean;
  documentsAccepted?: boolean;
  /** Matching grants for the current staff-only request. */
  grantedStaffPermissions?: StaffPermission[];
  registration_approval_state?: 'pending' | 'approved' | 'rejected';
}
export type AuthRequest = Request & {
  actor?: Actor;
  csrfRecoveryToken?: string;
};
export const Public = () => SetMetadata('public', true);
export const AdminOnly = () => SetMetadata('admin', true);
export const moderatorScopes = [
  'moderation.photo',
  'moderation.text',
  'support.complaints',
  'support.chat',
] as const;
export const staffPermissions = [
  'moderation.read',
  'moderation.decide',
  'registration.read',
  'registration.decide',
  ...moderatorScopes,
] as const;
export type StaffPermission = (typeof staffPermissions)[number];
const permissionReason = z
  .string()
  .trim()
  .min(3)
  .max(2000)
  .refine((value) => !value.includes('\0'));
export const staffPermissionChange = z.union([
  z.strictObject({
    permission: z.enum(staffPermissions),
    granted: z.boolean(),
    reason: permissionReason,
  }),
  z.strictObject({
    rights: z
      .array(z.enum(moderatorScopes))
      .max(moderatorScopes.length)
      .refine((value) => new Set(value).size === value.length),
    revokeLegacyModeration: z.boolean().optional(),
    reason: permissionReason,
  }),
]);
export const StaffPermissionOnly = (
  permission: StaffPermission,
  ...alternatives: StaffPermission[]
) =>
  applyDecorators(
    SetMetadata('admin', false),
    SetMetadata('staffPermissions', [permission, ...alternatives]),
  );
export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor =>
    context.switchToHttp().getRequest<AuthRequest>().actor!,
);
export const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const sessionCsrf = (secret: string) =>
  createHmac('sha256', secret)
    .update('raui:session-csrf:v1')
    .digest('base64url');
export const uuid = z.uuid();
export function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new BadRequestException({
      message: 'Validation failed',
      fields: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  return result.data;
}
export function verified(actor: Actor) {
  if (!actor.email_verified_at || !actor.phone_verified_at)
    throw new ForbiddenException('Email and phone verification required');
}
export function seller(actor: Actor) {
  verified(actor);
  if (!['owner', 'agent', 'agency', 'developer', 'admin'].includes(actor.role))
    throw new ForbiddenException('Seller role required');
}

export const listingContactReadySql = `(u.phone_verified_at IS NOT NULL OR (u.role IN ('agent','agency')
  AND EXISTS(SELECT 1 FROM seller_contact_phones p WHERE p.user_id=u.id AND p.slot IN (1,2))))`;

export function isApprovedAgent(actor: Actor) {
  return (
    actor.role === 'agent' && actor.registration_approval_state === 'approved'
  );
}

export function pendingSellerInventory(actor: Actor) {
  return (
    actor.registration_approval_state === 'pending' &&
    ['owner', 'agent', 'agency', 'developer'].includes(actor.role)
  );
}

const pendingSellerReads = new Set([
  '/v1/listings',
  '/v1/listings/summary',
  '/v1/account/listing-drafts/page',
  '/v1/account/listing-quality',
]);
const pendingBuyerReads = new Set([
  '/v1/account/collections/favorite',
  '/v1/account/collections/compare',
  '/v1/account/collections/recent',
  '/v1/account/saved-searches',
]);

export function emailListingRole(role: string) {
  return role === 'agent' || role === 'agency';
}

export function registrationPhoneRequired(role: string, staff: boolean) {
  return (
    loadConfig().REGISTRATION_PHONE_REQUIRED === 'true' &&
    (staff || !emailListingRole(role))
  );
}

function emailListingActor(actor: Actor) {
  return (
    emailListingRole(actor.role) &&
    !!actor.email_verified_at &&
    actor.registration_approval_state === 'approved'
  );
}

export function listingContactManager(actor: Actor) {
  if (!emailListingActor(actor)) seller(actor);
}

export function listingSeller(actor: Actor) {
  if (!emailListingActor(actor) || !actor.listing_contact_ready) seller(actor);
}
function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$32768$${salt}$${(await derive(password, salt)).toString('hex')}`;
}
export async function passwordMatches(password: string, stored: string) {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt' || parts[1] !== '32768')
    return false;
  const actual = await derive(password, parts[2]!);
  const expected = Buffer.from(parts[3]!, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', [
      context.getHandler(),
      context.getClass(),
    ]);
    const submitSupport =
      isPublic &&
      req.method === 'POST' &&
      req.route?.path === '/v1/support/tickets';

    if (
      isPublic &&
      (req.url.startsWith('/v1/auth/') ||
        req.url.split('?')[0] === '/v1/commerce/webhook' ||
        req.route?.path === '/health' ||
        req.route?.path === '/health/ready' ||
        req.route?.path === '/v1/launch-interest' ||
        isPrismRoute(req.route?.path) ||
        (publicSupportRequest(req) && !submitSupport))
    )
      return true;

    const bearer = req.headers.authorization?.match(
      /^Bearer ([A-Za-z0-9_-]{43})$/,
    )?.[1];
    const cookie = req.headers.cookie?.match(
      /(?:^|;\s*)raui_session=([A-Za-z0-9_-]{43})(?:;|$)/,
    )?.[1];
    const secret = bearer ?? cookie;
    if (!secret) {
      if (isPublic) return true;
      throw new UnauthorizedException();
    }
    const [actor] = await this.db.rows<
      Actor & { csrf_hash: string; documentsAccepted: boolean }
    >(
      `SELECT u.id,u.role,u.email_verified_at,u.phone_verified_at,${listingContactReadySql} AS listing_contact_ready,u.registration_approval_state,s.id AS session_id,s.csrf_hash,${documentsAcceptedSql} AS "documentsAccepted",
       s.token_hash=($4::text || $1::text) AS "staffSession"
       FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash IN ($1,$4::text || $1::text) AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active`,
      [
        hash(secret),
        registrationDocumentVersions.termsVersion,
        registrationDocumentVersions.privacyVersion,
        bearer ? 'staff-api:v1:' : 'staff:v1:',
      ],
    );
    if (!actor) throw new UnauthorizedException();
    if (actor.registration_approval_state === 'rejected')
      throw new ForbiddenException('Registration rejected');
    if (actor.registration_approval_state === 'pending' && !submitSupport) {
      const path = req.url.split('?')[0];
      const onboarding = new Set([
        'GET /v1/auth/me',
        'POST /v1/auth/social/profile/link',
        'POST /v1/me/organization-email-invitations/preview',
        'POST /v1/me/organization-email-invitations/accept',
        'GET /v1/auth/profile/registration-processing-consent',
        'DELETE /v1/auth/profile/registration-processing-consent',
        'GET /v1/auth/newsletter-consent',
        'PATCH /v1/auth/newsletter-consent',
        'POST /v1/auth/document-acceptance',
        'GET /v1/auth/csrf',
        'GET /v1/auth/sessions',
        'GET /v1/auth/last-login',
        'POST /v1/auth/logout',
        'POST /v1/auth/logout-all',
        'POST /v1/auth/password',
        'POST /v1/auth/email-change',
        'POST /v1/auth/email-change/resend',
        'POST /v1/auth/email-change/confirm',
        'DELETE /v1/auth/email-change',
        'POST /v1/auth/verification/email',
        'GET /v1/auth/verification/email/capabilities',
        'POST /v1/auth/verification/email/otp',
        'POST /v1/auth/verification/email/otp/confirm',
        'POST /v1/auth/verification/phone',
        'POST /v1/auth/verification/phone/confirm',
        'GET /v1/auth/verification/phone/capabilities',
        'POST /v1/auth/verification/phone/otp',
        'POST /v1/auth/verification/phone/otp/confirm',
        'POST /v1/auth/phone-sign-in/enroll',
      ]);
      const ownAgentDraft =
        actor.role === 'agent' &&
        ((path === '/v1/search/professional-profile' &&
          ['GET', 'PATCH'].includes(req.method)) ||
          (path === '/v1/search/professional-profile/image' &&
            req.method === 'PUT') ||
          (/^\/v1\/search\/professional-profile\/image\/[0-9a-f-]{36}$/i.test(
            path ?? '',
          ) &&
            ['GET', 'DELETE'].includes(req.method)) ||
          (path === '/v1/regions' && req.method === 'GET'));
      const ownWorkspaceRead =
        req.method === 'GET' &&
        ((pendingSellerInventory(actor) &&
          pendingSellerReads.has(path ?? '')) ||
          (actor.role === 'agent' && path === '/v1/listings/personal-stats') ||
          (actor.role === 'buyer' && pendingBuyerReads.has(path ?? '')));
      if (
        !ownWorkspaceRead &&
        !ownAgentDraft &&
        !onboarding.has(`${req.method} ${path}`) &&
        !(
          req.method === 'GET' &&
          /^\/v1\/auth\/verification\/phone\/otp\/[0-9a-f-]{36}\/delivery$/i.test(
            path ?? '',
          )
        ) &&
        !(
          req.method === 'DELETE' &&
          /^\/v1\/auth\/sessions\/[0-9a-f-]{36}$/i.test(path!)
        )
      )
        throw new ForbiddenException('Registration approval pending');
    }
    if (!bearer) req.csrfRecoveryToken = sessionCsrf(secret);
    if (!bearer && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const supplied = req.headers['x-csrf-token'];
      const validToken =
        typeof supplied === 'string' &&
        /^[A-Za-z0-9_-]{43}$/.test(supplied) &&
        (timingSafeEqual(
          Buffer.from(hash(supplied), 'hex'),
          Buffer.from(actor.csrf_hash, 'hex'),
        ) ||
          timingSafeEqual(
            Buffer.from(supplied),
            Buffer.from(req.csrfRecoveryToken!),
          ));
      if (req.headers.origin !== loadConfig().WEB_ORIGIN || !validToken)
        throw new ForbiddenException('CSRF validation failed');
    }
    if (
      !actor.documentsAccepted &&
      !isPublic &&
      !documentGateRoutes.has(req.method + ' ' + req.url.split('?')[0])
    )
      throw new HttpException(
        {
          code: 'account_documents_required',
          message: 'Current account documents must be accepted',
        },
        428,
      );
    const adminOnly = this.reflector.getAllAndOverride<boolean>('admin', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (adminOnly) {
      if (actor.role !== 'admin') throw new ForbiddenException();
      verified(actor);
    }
    const permissions = this.reflector.getAllAndOverride<StaffPermission[]>(
      'staffPermissions',
      [context.getHandler(), context.getClass()],
    );
    if (permissions) {
      verified(actor);
      if (actor.role !== 'admin') {
        const grants = await this.db.rows<{ permission: StaffPermission }>(
          'SELECT permission FROM staff_permission_grants WHERE user_id=$1 AND permission=ANY($2::text[])',
          [actor.id, permissions],
        );
        if (!grants.length)
          throw new ForbiddenException('Staff permission required');
        actor.grantedStaffPermissions = grants.map((grant) => grant.permission);
      }
    }
    if (adminOnly || permissions) await requireStaffSession(this.db, actor);
    // An optional session on a public route cannot disclose private data before acceptance.
    if (actor.documentsAccepted || !isPublic || submitSupport)
      req.actor = actor;
    return true;
  }
}
export async function requireStaffSession(
  db: Database,
  actor: Actor,
  sql?: Sql,
) {
  if (loadConfig().STAFF_TOTP_REQUIRED !== 'true') {
    if (!actor.staffSession)
      throw new ForbiddenException('Staff session required');
    return;
  }
  const [assurance] = await db.rows<{ assured: boolean }>(
    `SELECT true AS assured
     FROM sessions s
     JOIN staff_totp_factors f
       ON f.user_id=s.user_id AND f.id=s.staff_totp_factor_id
    WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL
      AND s.expires_at>clock_timestamp()
      AND s.staff_assured_until>clock_timestamp()
      AND f.activated_at IS NOT NULL`,
    [actor.session_id, actor.id],
    sql,
  );
  if (!assurance) throw new ForbiddenException('Staff second factor required');
}
const documentGateRoutes = new Set([
  'GET /v1/auth/me',
  'GET /v1/auth/profile/registration-processing-consent',
  'DELETE /v1/auth/profile/registration-processing-consent',
  'GET /v1/auth/newsletter-consent',
  'PATCH /v1/auth/newsletter-consent',
  'GET /v1/auth/csrf',
  'POST /v1/auth/document-acceptance',
  'POST /v1/auth/logout',
  'POST /v1/auth/logout-all',
]);
function publicSupportRequest(req: Request) {
  return (
    req.method === 'POST' &&
    ['/v1/support/tickets', '/v1/support/tickets/status'].includes(
      req.route?.path,
    )
  );
}
const authReadPaths = new Set([
  '/v1/auth/staff-totp/status',
  '/v1/auth/me',
  '/v1/auth/last-login',
  '/v1/auth/social/capabilities',
  '/v1/auth/csrf',
  '/v1/auth/email-sign-in/capabilities',
  '/v1/auth/phone-sign-in/capabilities',
  '/v1/auth/password-reset/capabilities',
]);

const requestIps = new WeakMap<Request, string>();

// Optional session metadata must never fall back to caller-supplied headers.
export function trustedSessionIp(req: Request | undefined) {
  return req ? requestIps.get(req) : undefined;
}

export function trustedRequestIp(req: Request) {
  const ip = trustedSessionIp(req);
  if (!ip)
    throw new ServiceUnavailableException('Request identity unavailable');
  return ip;
}

@Injectable()
export class RateGuard implements CanActivate {
  private readonly prismLimits = new PrismLimits();
  constructor(private readonly db: Database) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const launchInterest =
      req.method === 'POST' && req.route?.path === '/v1/launch-interest';
    const prismPath: unknown = req.route?.path;
    if (
      !req.url.startsWith('/v1/') &&
      !launchInterest &&
      !isPrismRoute(prismPath)
    )
      return true;
    const support = publicSupportRequest(req);
    const path = req.url.split('?')[0]!;
    const authRead =
      (req.method === 'GET' &&
        (authReadPaths.has(path) ||
          /^\/v1\/auth\/verification\/phone\/otp\/[0-9a-f-]{36}\/delivery$/i.test(
            path,
          ))) ||
      (req.method === 'POST' && path === '/v1/auth/phone-sign-in/delivery');
    const sensitive =
      launchInterest ||
      support ||
      (req.url.startsWith('/v1/auth/') && !authRead);
    const scope = launchInterest
      ? 'launch-interest'
      : support
        ? 'support'
        : sensitive
          ? 'auth'
          : 'api';
    const cfg = loadConfig();
    const peer = normalizeIp(req.socket?.remoteAddress ?? req.ip);
    const trusted = cfg.TRUSTED_PROXY_PEERS.split(',')
      .map((value) => normalizeIp(value.trim()))
      .filter(Boolean)
      .includes(peer);
    const forwarded = headerNames.some(
      (name) => req.headers[name] !== undefined,
    );
    let client = normalizeIp(req.ip) ?? peer ?? 'unknown';
    if (forwarded) {
      const identity =
        trusted && cfg.PROXY_IDENTITY_SECRET
          ? verifyIdentity(
              req.headers,
              req.method,
              req.originalUrl ?? req.url,
              cfg.PROXY_IDENTITY_SECRET,
            )
          : null;
      if (!identity)
        throw new ForbiddenException('Forwarded identity rejected');
      client = identity;
    } else if (trusted && isProduction(cfg)) {
      throw new ServiceUnavailableException(
        'Trusted ingress identity required',
      );
    }
    if (isPrismRoute(prismPath)) {
      if (
        req.method === 'POST' &&
        req.headers.origin &&
        req.headers.origin !== cfg.WEB_ORIGIN
      )
        throw new ForbiddenException('Origin rejected');
      const retryAfterSeconds = this.prismLimits.consume(prismPath, client);
      if (retryAfterSeconds)
        throw new HttpException(
          { message: 'Rate limit exceeded', retryAfterSeconds },
          429,
        );
      return true;
    }
    const limit = launchInterest ? LAUNCH_INTEREST_LIMIT : sensitive ? 30 : 300;
    const consume = async (key: string, maximum: number) => {
      const [row] = await this.db.rows<{
        count: number;
        retry_after_seconds: number;
      }>(
        `INSERT INTO rate_limits(key,count,reset_at) VALUES($1,1,now()+interval '1 minute') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.reset_at<now() THEN 1 ELSE rate_limits.count+1 END,reset_at=CASE WHEN rate_limits.reset_at<now() THEN now()+interval '1 minute' ELSE rate_limits.reset_at END
         RETURNING count, greatest(1, ceil(extract(epoch from reset_at - clock_timestamp())))::int AS retry_after_seconds`,
        [key],
      );
      if (row!.count > maximum) {
        context
          .switchToHttp()
          .getResponse<Response>()
          .setHeader('Retry-After', String(row!.retry_after_seconds));
        throw new HttpException('Rate limit exceeded', 429);
      }
    };
    if (forwarded)
      await consume(`proxy:${scope}:${peer}`, sensitive ? 300 : 3000);
    await consume(`${scope}:${client}`, limit);
    // Public credential endpoints reject cross-origin browser submissions too.
    if (
      sensitive &&
      !['GET', 'HEAD'].includes(req.method) &&
      req.headers.origin &&
      req.headers.origin !== cfg.WEB_ORIGIN
    )
      throw new ForbiddenException('Origin rejected');
    requestIps.set(req, client);
    return true;
  }
}
@Injectable()
export class Idempotency {
  constructor(private readonly db: Database) {}
  async run<T>(
    actor: Actor,
    scope: string,
    key: unknown,
    body: unknown,
    work: (sql: Sql) => Promise<T>,
    authorize?: (sql: Sql) => Promise<unknown>,
  ): Promise<T> {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(key))
      throw new BadRequestException(
        'Idempotency-Key (8..100 characters) required',
      );
    const requestHash = hash(JSON.stringify(body));
    return this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        `${actor.id}:${scope}:${key}`,
      ]);
      await authorize?.(sql);
      const [record] = await this.db.rows<{
        request_hash: string;
        response: T;
      }>(
        'SELECT request_hash,response FROM idempotency_records WHERE actor_id=$1 AND scope=$2 AND key=$3',
        [actor.id, scope, key],
        sql,
      );
      if (record) {
        if (record.request_hash !== requestHash)
          throw new ConflictException(
            'Idempotency key reused with another payload',
          );
        return record.response;
      }
      const response = await work(sql);
      await sql.query(
        'INSERT INTO idempotency_records(actor_id,scope,key,request_hash,response) VALUES($1,$2,$3,$4,$5)',
        [actor.id, scope, key, requestHash, JSON.stringify(response)],
      );
      return response;
    });
  }
}
