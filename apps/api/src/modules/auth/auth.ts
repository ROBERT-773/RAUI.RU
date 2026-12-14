import {
  Body,
  Headers,
  Header,
  HttpCode,
  HttpException,
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Res,
  Req,
  Module,
  Injectable,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
  UnprocessableEntityException,
  NotFoundException,
  Delete,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../database/database';
import { Audit } from '../audit/audit';
import {
  recordRegistrationAcceptance,
  recordSignupAcceptance,
  readRegistrationProcessingConsent,
  withdrawRegistrationProcessingConsent,
  signupAcceptanceSchema,
  documentsAcceptedSql,
  registrationDocumentVersions,
  sessionAcceptanceSchema,
} from './registration-acceptance';
import {
  newsletterConsentInput,
  readNewsletterConsent,
  writeNewsletterConsent,
} from './newsletter-consent';
import {
  Actor,
  AuthRequest,
  type moderatorScopes,
  listingContactReadySql,
  registrationPhoneRequired,
  CurrentActor,
  Public,
  hash,
  parse,
  token,
  passwordHash,
  passwordMatches,
  uuid,
  trustedRequestIp,
} from '../../common/security';
import { isProduction, loadConfig } from '../../config';
import {
  checkEmailActor,
  emailChangeSchema,
  hasStaffAccess,
  pendingEmailChangeSql,
  RegistrationEmailChanges,
  registrationEmailSchema,
} from './email-change';
import { EmailSignInService } from './email-sign-in';
import {
  EmailVerificationController,
  EmailVerificationService,
  markEmailVerified,
} from './email-verification';
import {
  ConfiguredEmailSignInDelivery,
  EmailSignInDelivery,
  emailSignInAvailable,
} from './email-sign-in-delivery';
import { StaffTotpController } from './staff-totp-controller';
import { SessionLoginCleanup, sessionLoginDetails } from './session-login';
import {
  beginStaffSignIn,
  finishStaffSignIn,
  staffLoginEligible,
} from './staff-sign-in';
import { guardLoginPhoneChange } from './contact-guards';
import {
  ContactSettingsController,
  ContactSettingsService,
} from './contact-settings';
import {
  PhoneSignInService,
  phoneSignInAvailable,
  phoneSignInConfirmSchema,
  phoneSignInSignupProofSchema,
} from './phone-sign-in';
import {
  ConfiguredDelivery,
  VerificationDelivery,
  VerificationMessage,
} from './delivery';
import {
  PhoneOtpService,
  phoneOtpRequestSchema,
  lockPhoneOtpActor,
  invalidatePhoneChallenges,
  reservePhoneOtpSend,
} from './phone-otp';
import {
  PhoneOtpDelivery,
  ConfiguredPhoneOtpDelivery,
} from './phone-otp-delivery';
import { NotificoreSmsWorker } from './notificore-outbox';
import {
  ConfiguredPasswordRecoveryMail,
  PasswordRecoveryController,
  PasswordRecoveryMail,
  PasswordRecoveryService,
  passwordRecoveryCodeCapabilities,
} from './password-recovery';
export const passwordSchema = z.string().min(8).max(128);
export const changePasswordSchema = z.strictObject({
  password: passwordSchema,
  currentPassword: z.string().min(1).max(128).optional(),
  expectedUserId: z.uuid().optional(),
});
const passwordChangeMode = `CASE
  WHEN ${hasStaffAccess} THEN 'recovery-link'
  WHEN s.password_change_until>clock_timestamp() THEN 'recent-code'
  ELSE 'current-password' END`;
const staffReadPermissions = `ARRAY(
  SELECT g.permission FROM staff_permission_grants g WHERE g.user_id=u.id
    AND u.active AND u.registration_approval_state='approved'
    AND u.email_verified_at IS NOT NULL AND u.phone_verified_at IS NOT NULL
    AND g.permission IN ('moderation.read','registration.read','moderation.photo',
      'moderation.text','support.complaints','support.chat')
  ORDER BY g.permission
) AS staff_read_permissions`;
const emailSchema = registrationEmailSchema;
export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z
      .string()
      .trim()
      .max(100)
      .refine(
        (value) => (value.match(/\p{L}/gu)?.length ?? 0) >= 2,
        'Введите имя, в котором есть хотя бы две буквы.',
      ),
    acceptance: signupAcceptanceSchema,
    role: z.enum(['buyer', 'owner', 'agent', 'agency', 'developer']),
    familyName: z.string().trim().min(1).max(60).optional(),
    patronymic: z.string().trim().min(1).max(60).optional(),
  })
  .strict();
export const changeAccountRoleSchema = z.strictObject({
  expectedUserId: z.uuid(),
  previousRole: registerSchema.shape.role,
  role: registerSchema.shape.role,
});
export const registerWithPhoneSchema = registerSchema.extend(
  phoneSignInSignupProofSchema.shape,
);
export const phoneSignInEnrollmentSchema = phoneSignInConfirmSchema.extend({
  password: z.string().max(128),
});
const passwordLoginFields = {
  password: z.string().max(128),
  transport: z.enum(['cookie', 'bearer']).default('cookie'),
};
export const loginSchema = z.union([
  z.strictObject({ email: emailSchema, ...passwordLoginFields }),
  phoneOtpRequestSchema.extend(passwordLoginFields),
  z.strictObject({
    publicId: z
      .string()
      .regex(/^[1-9][0-9]{0,18}$/)
      .refine((value) => value.length < 19 || value <= '9223372036854775807'),
    ...passwordLoginFields,
  }),
]);

const cookieOnly = { transport: z.literal('cookie').default('cookie') };
export const staffPasswordSchema = z.union([
  loginSchema.options[0].extend(cookieOnly),
  loginSchema.options[1].extend(cookieOnly),
  loginSchema.options[2].extend(cookieOnly),
]);

type StaffLoginResult =
  { ticket: string } | Awaited<ReturnType<AuthService['issueSession']>>;
function passwordLoginIdentity(input: z.infer<typeof loginSchema>) {
  if ('phone' in input)
    return {
      condition: 'phone=$1 AND phone_verified_at IS NOT NULL',
      value: input.phone,
      fallbackRateKey: 'phone:' + input.phone,
    };
  if ('publicId' in input)
    return {
      condition: 'public_id=$1',
      value: input.publicId,
      fallbackRateKey: 'id:' + input.publicId,
    };
  return {
    condition: 'email=$1',
    value: input.email,
    fallbackRateKey: input.email,
  };
}

interface User {
  id: string;
  public_id: string;
  created_at: string;
  updated_at: string;
  email: string;
  display_name: string;
  family_name?: string | null;
  patronymic?: string | null;
  role: string;
  active: boolean;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  phone_sign_in_enrolled_at: string | null;
  phone: string | null;
  password_hash: string;
  documentsAccepted?: boolean;
  registration_approval_state: 'pending' | 'approved' | 'rejected';
  registration_approval_reason?: string | null;
  staff_read_permissions?: (
    'moderation.read' | 'registration.read' | (typeof moderatorScopes)[number]
  )[];
}
function publicUser(user: User) {
  return {
    id: user.id,
    public_id: user.public_id,
    email: user.email,
    display_name: user.display_name,
    ...(user.family_name && { family_name: user.family_name }),
    ...(user.patronymic && { patronymic: user.patronymic }),
    documentsAccepted: user.documentsAccepted === true,
    role: user.role,
    ...(user.staff_read_permissions && {
      staffReadPermissions: user.staff_read_permissions,
    }),
    active: user.active,
    registration_approval_state: user.registration_approval_state,
    registration_approval_reason: user.registration_approval_reason ?? null,
    email_verified_at: user.email_verified_at,
    phone_verified_at: user.phone_verified_at,
    phone_sign_in_enrolled_at: user.phone_sign_in_enrolled_at ?? null,
    phone: user.phone,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  readonly emailChanges: RegistrationEmailChanges;
  constructor(
    private readonly db: Database,
    private readonly audit: Audit,
    private readonly delivery: VerificationDelivery,
  ) {
    this.emailChanges = new RegistrationEmailChanges(db, audit, delivery);
  }
  async challenge(
    user: User,
    purpose: Exclude<VerificationMessage['purpose'], 'email_change'>,
    destination: string,
    actor?: Actor,
    clientIp?: string,
  ) {
    const secret = token();
    await this.db.transaction(async (sql) => {
      if (actor) await lockPhoneOtpActor(sql, actor);
      else
        await sql.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [
          user.id,
        ]);
      if (purpose === 'phone') {
        if (!clientIp)
          throw new ServiceUnavailableException('Request identity unavailable');
        await guardLoginPhoneChange(sql, user.id, destination);
        await reservePhoneOtpSend(sql, user.id, destination, clientIp);
        await invalidatePhoneChallenges(sql, user.id);
      }
      await sql.query(
        'UPDATE auth_challenges SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',
        [user.id, purpose],
      );
      await sql.query(
        'INSERT INTO auth_challenges(user_id,purpose,token_hash,destination,expires_at) VALUES($1,$2,$3,$4,now()+$5::interval)',
        [
          user.id,
          purpose,
          hash(secret),
          destination,
          purpose === 'email' ? '24 hours' : '15 minutes',
        ],
      );
      await this.audit.record(
        sql,
        user.id,
        `auth.${purpose}.requested`,
        'user',
        user.id,
      );
    });
    try {
      await this.delivery.send({ destination, purpose, token: secret });
    } catch (error) {
      if (purpose !== 'reset') throw error;
      // Never attach provider errors: they may contain destinations or tokens.
      this.logger.warn('auth.password_reset.delivery_failed');
    }
  }
  async register(body: unknown, res: Response) {
    const input = parse(registerSchema, body);
    const encoded = await passwordHash(input.password);
    const session = await this.db.transaction(async (sql) => {
      const user = await this.createPendingUser(sql, input, encoded);
      return this.issueSession(sql, user.id, res.req);
    });
    const verificationDelivery = await this.sendRegistrationEmail(session.user);
    const signedIn = this.respondSession(res, session);
    return { ...signedIn.user, ...signedIn, verificationDelivery };
  }
  async registerWithPhone(
    body: unknown,
    signIn: PhoneSignInService,
    res: Response,
  ) {
    const input = parse(registerWithPhoneSchema, body);
    await signIn.checkSignup(input);
    const encoded = await passwordHash(input.password);
    const session = await this.db.transaction(async (sql) => {
      await signIn.consumeSignup(sql, input);
      const user = await this.createPendingUser(
        sql,
        input,
        encoded,
        input.phone,
      );
      return this.issueSession(sql, user.id, res.req);
    });
    const verificationDelivery = await this.sendRegistrationEmail(session.user);
    return { ...this.respondSession(res, session), verificationDelivery };
  }
  async createPendingUser(
    sql: Sql,
    input: Omit<z.infer<typeof registerSchema>, 'password'>,
    encoded: string,
    phone: string | null = null,
  ) {
    const [created] = await this.db.rows<User>(
      `INSERT INTO users(
         email,password_hash,display_name,role,registration_approval_state,phone,phone_verified_at,phone_sign_in_enrolled_at,family_name,patronymic
       ) VALUES($1,$2,$3,$4,'pending',$5,CASE WHEN $5::text IS NOT NULL THEN now() END,
         CASE WHEN $5::text IS NOT NULL THEN now() END,$6,$7) RETURNING *`,
      [
        input.email,
        encoded,
        input.displayName,
        input.role,
        phone,
        input.familyName ?? null,
        input.patronymic ?? null,
      ],
      sql,
    );
    await recordSignupAcceptance(sql, created!.id, input.acceptance);
    await sql.query(
      'INSERT INTO registration_approval_requests(user_id) VALUES($1)',
      [created!.id],
    );
    await this.audit.record(
      sql,
      created!.id,
      'auth.registered',
      'user',
      created!.id,
    );
    return created!;
  }
  async sendRegistrationEmail(user: User) {
    let verificationDelivery: 'accepted' | 'unavailable' = 'accepted';
    try {
      await this.challenge(user, 'email', user.email);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      verificationDelivery = 'unavailable';
    }
    return verificationDelivery;
  }
  async login(body: unknown, res: Response) {
    const input = parse(loginSchema, body);
    const session = await this.withPassword(input, async (sql, id) => {
      // Programmatic access must start with a fresh password verification.
      // withPassword already locks this account through session creation.
      if (
        input.transport === 'bearer' &&
        loadConfig().STAFF_TOTP_REQUIRED === 'false'
      ) {
        const eligible = await sql.query(
          `SELECT u.id FROM users u WHERE u.id=$1 AND ${staffLoginEligible}`,
          [id],
        );
        if (eligible.rowCount)
          return this.issueSession(sql, id, res.req, false, { mode: 'api' });
      }
      return this.issueSession(sql, id, res.req);
    });
    return this.respondSession(res, session, input.transport);
  }
  staffPassword(body: unknown, res: Response) {
    const input = parse(staffPasswordSchema, body);
    return this.staffFirstFactor(res, (verified) =>
      this.withPassword(input, verified),
    );
  }
  async staffFirstFactor(
    res: Response,
    verify: (
      complete: (sql: Sql, id: string) => Promise<StaffLoginResult>,
    ) => Promise<StaffLoginResult>,
  ) {
    const result = await verify((sql, id) =>
      beginStaffSignIn(sql, id, (tx, userId) =>
        this.issueSession(tx, userId, res.req, false, { mode: 'direct' }),
      ),
    );
    // Both password and SMS transactions must commit before we send any cookie.
    return 'ticket' in result ? result : this.respondSession(res, result);
  }
  async staffConfirm(body: unknown, res: Response) {
    const session = await finishStaffSignIn(
      this.db,
      body,
      (sql, id, factorId) =>
        this.issueSession(sql, id, res.req, false, { mode: 'totp', factorId }),
    );
    return this.respondSession(res, session);
  }
  private async withPassword<T>(
    input: z.infer<typeof loginSchema>,
    onVerified: (sql: Sql, id: string) => Promise<T>,
  ) {
    const identity = passwordLoginIdentity(input);
    const [user] = await this.db.rows<User>(
      `SELECT * FROM users WHERE ${identity.condition}`,
      [identity.value],
    );
    await this.checkPasswordRate(user?.email ?? identity.fallbackRateKey);
    const valid = await passwordMatches(
      input.password,
      user?.password_hash ?? `scrypt$32768$invalid$${'0'.repeat(128)}`,
    );
    if (
      !user ||
      !user.active ||
      !valid ||
      user.registration_approval_state === 'rejected'
    )
      throw new UnauthorizedException('Invalid credentials');
    return this.db.transaction(async (sql) => {
      // A reassigned identifier must never switch the account whose password was checked.
      const [current] = await this.db.rows<User>(
        `SELECT * FROM users WHERE id=$2 AND ${identity.condition} FOR UPDATE`,
        [identity.value, user.id],
        sql,
      );
      if (
        !current?.active ||
        current.registration_approval_state === 'rejected' ||
        current.password_hash !== user.password_hash
      )
        throw new UnauthorizedException('Invalid credentials');
      return onVerified(sql, current.id);
    });
  }
  async issueSession(
    sql: Sql,
    userId: string,
    req: Request,
    verifiedByCode = false,
    staff?: { mode: 'direct' | 'api' } | { mode: 'totp'; factorId: string },
  ) {
    const [user] = await this.db.rows<User>(
      `SELECT u.*, ${staffReadPermissions}, ${documentsAcceptedSql} AS "documentsAccepted" FROM users u WHERE u.id=$1`,
      [
        userId,
        registrationDocumentVersions.termsVersion,
        registrationDocumentVersions.privacyVersion,
      ],
      sql,
    );
    if (!user) throw new UnauthorizedException();
    const secret = token();
    const csrf = token();
    const days = loadConfig().SESSION_DAYS;
    const { ip, device } = sessionLoginDetails(req);
    await sql.query(
      `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at,password_change_until,staff_totp_factor_id,staff_assured_until,login_ip,login_device)
       VALUES($1,$2,$3,now()+$4*interval '1 day',CASE WHEN $5::boolean THEN clock_timestamp()+interval '15 minutes' END,
         $6::uuid,CASE WHEN $6::uuid IS NOT NULL THEN clock_timestamp()+interval '15 minutes' END,$7,$8)`,
      [
        userId,
        staff?.mode === 'direct'
          ? 'staff:v1:' + hash(secret)
          : staff?.mode === 'api'
            ? 'staff-api:v1:' + hash(secret)
            : hash(secret),
        hash(csrf),
        days,
        verifiedByCode,
        staff?.mode === 'totp' ? staff.factorId : null,
        ip,
        device,
      ],
    );
    await this.audit.record(sql, userId, 'auth.login', 'user', userId);
    return { user, secret, csrf, days };
  }
  respondSession(
    res: Response,
    {
      user,
      secret,
      csrf,
      days,
    }: Awaited<ReturnType<AuthService['issueSession']>>,
    transport: 'cookie' | 'bearer' = 'cookie',
  ) {
    if (transport === 'cookie')
      res.cookie('raui_session', secret, {
        httpOnly: true,
        secure: isProduction(loadConfig()),
        sameSite: 'lax',
        path: '/',
        maxAge: days * 86400000,
      });
    res.setHeader('Cache-Control', 'no-store');
    return {
      user: publicUser(user),
      csrfToken: csrf,
      ...(transport === 'bearer' ? { sessionToken: secret } : {}),
    };
  }
  private async checkPasswordRate(identifier: string) {
    const [counter] = await this.db.rows<{ count: number }>(
      `INSERT INTO rate_limits(key,count,reset_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.reset_at<now() THEN 1 ELSE rate_limits.count+1 END, reset_at=CASE WHEN rate_limits.reset_at<now() THEN now()+interval '15 minutes' ELSE rate_limits.reset_at END RETURNING count`,
      [`login:${hash(identifier)}`],
    );
    if (counter!.count > 15)
      throw new UnauthorizedException('Login temporarily unavailable');
  }
  async enrollPhoneSignIn(
    actor: Actor,
    body: unknown,
    signIn: PhoneSignInService,
  ) {
    const { password, ...proof } = parse(phoneSignInEnrollmentSchema, body);
    if (!phoneSignInAvailable())
      throw new ServiceUnavailableException('SMS sign-in unavailable');
    const [user] = await this.db.rows<User>('SELECT * FROM users WHERE id=$1', [
      actor.id,
    ]);
    if (!user) throw new UnauthorizedException('Invalid credentials');
    await this.checkPasswordRate(user.email);
    if (!(await passwordMatches(password, user.password_hash)))
      throw new UnauthorizedException('Invalid credentials');
    const result = await signIn.confirm(
      proof,
      async (sql) => {
        await lockPhoneOtpActor(sql, actor);
        const updated = await sql.query(
          'UPDATE users SET phone_sign_in_enrolled_at=clock_timestamp() WHERE id=$1 AND password_hash=$2 AND phone=$3 AND phone_verified_at IS NOT NULL',
          [actor.id, user.password_hash, proof.phone],
        );
        if (!updated.rowCount)
          throw new UnauthorizedException('Invalid credentials');
        await this.audit.record(
          sql,
          actor.id,
          'auth.phone_sign_in.enrolled',
          'user',
          actor.id,
        );
        return { enabled: true as const };
      },
      actor.id,
    );
    if (result.kind !== 'session') throw new UnauthorizedException();
    return result.session;
  }
  async communityCount() {
    const [result] = await this.db.rows<{ count: string }>(
      'SELECT public.community_registration_count() AS count',
    );
    if (!result)
      throw new ServiceUnavailableException('Счётчик временно недоступен.');
    return { count: Number(result.count) };
  }
  async changeRole(actor: Actor, body: unknown) {
    const input = parse(changeAccountRoleSchema, body);
    if (input.expectedUserId !== actor.id)
      throw new ConflictException('Аккаунт изменился.');
    return this.db.transaction(async (sql) => {
      const [user] = await this.db.rows<{ role: string; allowed: boolean }>(
        `SELECT u.role, (u.active AND u.registration_approval_state='approved'
            AND NOT (${hasStaffAccess})) AS allowed
         FROM users u WHERE u.id=$1 FOR UPDATE OF u`,
        [actor.id],
        sql,
      );
      if (!user?.allowed)
        throw new ForbiddenException('Смена типа кабинета недоступна.');
      if (user.role === input.role) return { role: user.role };
      if (user.role !== input.previousRole)
        throw new ConflictException(
          'Тип кабинета уже изменён. Обновите профиль.',
        );
      await sql.query(
        'UPDATE users SET role=$2, updated_at=clock_timestamp() WHERE id=$1',
        [actor.id, input.role],
      );
      await this.audit.record(
        sql,
        actor.id,
        'auth.role.changed',
        'user',
        actor.id,
        {
          previousRole: user.role,
          role: input.role,
        },
      );
      return { role: input.role };
    });
  }
  async acceptDocuments(actor: Actor, body: unknown) {
    const acceptance = parse(sessionAcceptanceSchema, body);
    if (acceptance.expectedUserId !== actor.id)
      throw new ConflictException('Account changed');
    await recordRegistrationAcceptance(this.db.pool, actor.id, acceptance);
    return { documentsAccepted: true };
  }
  registrationProcessingConsent(actor: Actor) {
    return readRegistrationProcessingConsent(this.db.pool, actor.id);
  }
  withdrawRegistrationProcessingConsent(actor: Actor) {
    return withdrawRegistrationProcessingConsent(this.db.pool, actor.id);
  }
  newsletterConsent(actor: Actor) {
    return readNewsletterConsent(this.db.pool, actor.id);
  }
  updateNewsletterConsent(actor: Actor, body: unknown) {
    const { subscribed } = parse(newsletterConsentInput, body);
    return this.db.transaction(async (sql) => {
      await sql.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [
        actor.id,
      ]);
      await writeNewsletterConsent(sql, actor.id, subscribed);
      return readNewsletterConsent(sql, actor.id);
    });
  }
  async me(actor: Actor) {
    const [user] = await this.db.rows<
      User & {
        listing_contact_ready: boolean;
        password_change_mode: string;
        pending_email_change: {
          id: string;
          email: string;
          expiresAt: string;
          resendAt: string;
        } | null;
      }
    >(
      `SELECT u.*,${listingContactReadySql} AS listing_contact_ready,r.reason AS registration_approval_reason,${staffReadPermissions},${passwordChangeMode} AS password_change_mode, ${pendingEmailChangeSql} AS pending_email_change
       FROM users u JOIN sessions s ON s.user_id=u.id
       LEFT JOIN registration_approval_requests r ON r.user_id=u.id WHERE u.id=$1 AND s.id=$2`,
      [actor.id, actor.session_id],
    );
    if (!user) throw new UnauthorizedException();
    return {
      ...publicUser(user),
      documentsAccepted: actor.documentsAccepted === true,
      registrationAutoApproveEmail:
        loadConfig().REGISTRATION_AUTO_APPROVE_EMAIL === 'true' &&
        user.role !== 'admin' &&
        user.password_change_mode !== 'recovery-link',
      listing_contact_ready: user.listing_contact_ready,
      registrationPhoneRequired: registrationPhoneRequired(
        user.role,
        user.password_change_mode === 'recovery-link',
      ),
      twoFactorEnabled: false,
      canChangeRole:
        user.active &&
        user.registration_approval_state === 'approved' &&
        user.password_change_mode !== 'recovery-link',
      passwordChangeMode: user.password_change_mode,
      pendingEmailChange:
        user.password_change_mode === 'recovery-link'
          ? null
          : user.pending_email_change,
    };
  }
  private async authorizeCredentialChange(
    actor: Actor,
    currentPassword?: string,
  ) {
    const state = (sql?: Sql) =>
      this.db.rows<{ email: string; password_hash: string; mode: string }>(
        `SELECT u.email,u.password_hash,${passwordChangeMode} AS mode FROM users u JOIN sessions s ON s.user_id=u.id
       WHERE u.id=$1 AND s.id=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.active`,
        [actor.id, actor.session_id],
        sql,
      );
    const [before] = await state();
    if (!before) throw new UnauthorizedException();
    if (before.mode === 'recovery-link') throw new ForbiddenException();
    let passwordVerified = false;
    if (currentPassword !== undefined) {
      try {
        await this.checkPasswordRate(before.email);
      } catch (e) {
        if (e instanceof UnauthorizedException)
          throw new HttpException('Too many password attempts', 429);
        throw e;
      }
      passwordVerified = await passwordMatches(
        currentPassword,
        before.password_hash,
      );
      if (!passwordVerified) throw new ForbiddenException();
    }
    if (!passwordVerified && before.mode !== 'recent-code')
      throw new ForbiddenException();
    return async (sql: Sql) => {
      await lockPhoneOtpActor(sql, actor);
      const [current] = await state(sql);
      if (
        !current ||
        current.mode === 'recovery-link' ||
        current.email !== before.email ||
        current.password_hash !== before.password_hash ||
        (!passwordVerified && current.mode !== 'recent-code')
      )
        throw new ForbiddenException();
    };
  }
  async requestEmailChange(actor: Actor, body: unknown) {
    const input = parse(emailChangeSchema, body);
    checkEmailActor(actor, input.expectedUserId);
    const authorize = await this.authorizeCredentialChange(
      actor,
      input.currentPassword,
    );
    return this.emailChanges.send(actor, { email: input.email, authorize });
  }
  async changePassword(actor: Actor, body: unknown, req: Request) {
    const { password, currentPassword, expectedUserId } = parse(
      changePasswordSchema,
      body,
    );
    if (expectedUserId && expectedUserId !== actor.id)
      throw new ConflictException('Аккаунт изменился.');
    const authorize = await this.authorizeCredentialChange(
      actor,
      currentPassword,
    );
    const newHash = await passwordHash(password);
    return this.db.transaction(async (sql) => {
      await authorize(sql);
      await sql.query(
        'UPDATE users SET password_hash=$2,updated_at=clock_timestamp() WHERE id=$1',
        [actor.id, newHash],
      );
      await sql.query(
        "UPDATE auth_challenges SET used_at=clock_timestamp() WHERE user_id=$1 AND purpose='reset' AND used_at IS NULL",
        [actor.id],
      );
      await sql.query(
        'UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',
        [actor.id],
      );
      await this.audit.record(
        sql,
        actor.id,
        'auth.password.changed',
        'user',
        actor.id,
      );
      return this.issueSession(sql, actor.id, req);
    });
  }
  async request(body: unknown, purpose: 'email' | 'reset', actor?: Actor) {
    if (actor) {
      const [user] = await this.db.rows<User>(
        'SELECT * FROM users WHERE id=$1',
        [actor.id],
      );
      await this.challenge(user!, purpose, user!.email);
    } else {
      const input = parse(z.object({ email: emailSchema }).strict(), body);
      const started = performance.now();
      const [user] = await this.db.rows<User>(
        'SELECT * FROM users WHERE email=$1 AND active',
        [input.email],
      );
      if (user) await this.challenge(user, purpose, user.email);
      if (purpose === 'reset') {
        // Cover the configured gateway's 5s timeout for both account paths.
        // This is a latency floor, not a constant-time guarantee under load.
        await new Promise<void>((resolve) =>
          setTimeout(
            resolve,
            Math.max(0, 5100 - (performance.now() - started)),
          ),
        );
      }
    }
    return { accepted: true };
  }
  async requestPhone(actor: Actor, body: unknown, clientIp: string) {
    if (loadConfig().PHONE_LEGACY_TOKEN_ENABLED === 'false')
      throw new ServiceUnavailableException('Phone verification unavailable');
    const input = parse(phoneOtpRequestSchema, body);
    const [user] = await this.db.rows<User>('SELECT * FROM users WHERE id=$1', [
      actor.id,
    ]);
    // Fresh session authorization is repeated inside allocation's user lock.
    await this.challenge(user!, 'phone', input.phone, actor, clientIp);
    return { accepted: true };
  }
  async confirm(
    body: unknown,
    purpose: 'email' | 'phone' | 'reset',
    actor?: Actor,
  ) {
    const input = parse(
      z
        .object({
          token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          ...(purpose === 'reset' ? { password: passwordSchema } : {}),
        })
        .strict(),
      body,
    );
    if (
      purpose === 'email' &&
      (await this.emailChanges.needsOwner(input.token))
    )
      return { requiresEmailChangeConfirmation: true };
    const resetPassword =
      purpose === 'reset'
        ? (input as { password: string }).password
        : undefined;
    const newHash = resetPassword ? await passwordHash(resetPassword) : null;
    await this.db.transaction(async (sql) => {
      if (purpose === 'phone' && actor) await lockPhoneOtpActor(sql, actor);
      const [challenge] = await this.db.rows<{
        id: string;
        user_id: string;
        destination: string;
        staff_account?: boolean;
      }>(
        purpose === 'phone'
          ? `SELECT c.* FROM auth_challenges c WHERE c.token_hash=$1 AND c.purpose=$2 AND c.user_id=$3 AND c.used_at IS NULL AND c.expires_at>clock_timestamp() FOR UPDATE OF c`
          : `SELECT c.*, (${hasStaffAccess}) AS staff_account FROM auth_challenges c JOIN users u ON u.id=c.user_id WHERE c.token_hash=$1 AND c.purpose=$2 AND c.used_at IS NULL AND c.expires_at>clock_timestamp() AND u.active AND (c.purpose NOT IN ('email','reset') OR lower(c.destination)=lower(u.email)) FOR UPDATE OF c,u`,
        purpose === 'phone'
          ? [hash(input.token), purpose, actor!.id]
          : [hash(input.token), purpose],
        sql,
      );
      if (!challenge || (actor && challenge.user_id !== actor.id))
        throw new BadRequestException('Invalid or expired verification');
      if (resetPassword && challenge.staff_account && resetPassword.length < 12)
        throw new UnprocessableEntityException(
          'Staff passwords require at least 12 characters',
        );
      await sql.query('UPDATE auth_challenges SET used_at=now() WHERE id=$1', [
        challenge.id,
      ]);
      if (purpose === 'email') {
        await markEmailVerified(sql, challenge.user_id);
      }
      if (purpose === 'phone') {
        const current = await sql.query(
          'SELECT id FROM auth_challenges WHERE id=$1 AND expires_at>clock_timestamp()',
          [challenge.id],
        );
        if (!current.rowCount)
          throw new BadRequestException('Invalid or expired verification');
        await guardLoginPhoneChange(
          sql,
          challenge.user_id,
          challenge.destination,
        );
        await invalidatePhoneChallenges(sql, challenge.user_id);
        await sql.query(
          'UPDATE users SET phone=$2,phone_verified_at=now(),updated_at=now() WHERE id=$1',
          [challenge.user_id, challenge.destination],
        );
      }
      if (purpose === 'reset') {
        await sql.query(
          `UPDATE users u SET password_hash=$2,updated_at=now(),
             email_verified_at=CASE WHEN u.email_verified_at IS NULL AND EXISTS (
               SELECT 1 FROM legacy_registration_accounts l
               WHERE l.account_id=u.id AND NOT l.linked_existing AND l.email=u.email
             ) THEN now() ELSE u.email_verified_at END
           WHERE u.id=$1`,
          [challenge.user_id, newHash],
        );
        await sql.query(
          'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [challenge.user_id],
        );
      }
      await this.audit.record(
        sql,
        challenge.user_id,
        `auth.${purpose}.confirmed`,
        'user',
        challenge.user_id,
      );
    });
    return { ok: true };
  }
  async logout(actor: Actor, all: boolean, res: Response) {
    await this.db.transaction(async (sql) => {
      if (all) await lockPhoneOtpActor(sql, actor);
      await sql.query(
        all
          ? 'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL'
          : 'UPDATE sessions SET revoked_at=now() WHERE id=$1',
        [all ? actor.id : actor.session_id],
      );
      await this.audit.record(
        sql,
        actor.id,
        all ? 'auth.logout_all' : 'auth.logout',
        'user',
        actor.id,
      );
    });
    res.clearCookie('raui_session', { path: '/' });
    return { ok: true };
  }
  async lastLogin(actor: Actor) {
    const [login] = await this.db.rows<{
      created_at: Date;
      current: boolean;
      device: string | null;
      ip: string | null;
    }>(
      `SELECT s.created_at, s.id=$2 AS current, s.login_device AS device, host(s.login_ip) AS ip
       FROM sessions s
       WHERE s.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at>statement_timestamp()
         AND EXISTS (SELECT 1 FROM sessions active_session
           WHERE active_session.id=$2 AND active_session.user_id=$1 AND active_session.revoked_at IS NULL
             AND active_session.expires_at>statement_timestamp())
       ORDER BY s.created_at DESC,s.id DESC LIMIT 1`,
      [actor.id, actor.session_id],
    );
    if (!login) throw new UnauthorizedException();
    return login;
  }
  async sessions(actor: Actor) {
    return this.db.rows(
      'SELECT id,created_at,expires_at FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 100',
      [actor.id],
    );
  }
  async revoke(actor: Actor, id: string) {
    parse(uuid, id);
    await this.db.transaction(async (sql) => {
      const result = await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2 RETURNING id',
        [id, actor.id],
      );
      if (!result.rowCount) throw new NotFoundException();
      await this.audit.record(
        sql,
        actor.id,
        'auth.session.revoked',
        'session',
        id,
      );
    });
    return { ok: true };
  }
}
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: PhoneOtpService,
    private readonly phoneSignIn: PhoneSignInService,
    private readonly emailSignIn: EmailSignInService,
  ) {}
  @Get('profile/registration-processing-consent')
  @Header('Cache-Control', 'no-store')
  registrationProcessingConsent(@CurrentActor() actor: Actor) {
    return this.auth.registrationProcessingConsent(actor);
  }
  @Delete('profile/registration-processing-consent')
  @Header('Cache-Control', 'no-store')
  withdrawRegistrationProcessingConsent(@CurrentActor() actor: Actor) {
    return this.auth.withdrawRegistrationProcessingConsent(actor);
  }
  @Get('newsletter-consent')
  @Header('Cache-Control', 'no-store')
  newsletterConsent(@CurrentActor() actor: Actor) {
    return this.auth.newsletterConsent(actor);
  }
  @Patch('newsletter-consent')
  @Header('Cache-Control', 'no-store')
  updateNewsletterConsent(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.auth.updateNewsletterConsent(actor, body);
  }
  @Public() @Get('community-count') communityCount(
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, max-age=30');
    return this.auth.communityCount();
  }
  @Post('role') changeRole(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.changeRole(actor, body);
  }
  @Public() @Get('email-sign-in/capabilities') emailSignInCapabilities() {
    return { available: emailSignInAvailable() };
  }
  @Public() @Post('email-sign-in') async requestEmailSignIn(
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.emailSignIn.request(body, key);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const result = error.getResponse() as { retryAfterSeconds?: number };
        if (result.retryAfterSeconds)
          res.setHeader('Retry-After', result.retryAfterSeconds);
      }
      throw error;
    }
  }
  @Public() @Post('email-sign-in/confirm') async confirmEmailSignIn(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.emailSignIn.confirm(body, (sql, id) =>
      this.auth.issueSession(sql, id, res.req, true),
    );
    return this.auth.respondSession(res, session);
  }
  @Public() @Post('register') register(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.register(body, res);
  }
  @Public() @Post('login') login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.login(body, res);
  }
  @Public() @Get('phone-sign-in/capabilities') phoneSignInCapabilities(
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return { available: phoneSignInAvailable() };
  }
  @Public()
  @Post('staff-sign-in/password')
  @Header('Cache-Control', 'no-store')
  staffPassword(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffPassword(body, res);
  }
  @Public()
  @Post('staff-sign-in/sms')
  @Header('Cache-Control', 'no-store')
  async staffSms(
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.phoneSignIn.request(
        body,
        key,
        true,
        trustedRequestIp(req),
      );
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const { retryAfterSeconds } = error.getResponse() as {
          retryAfterSeconds?: number;
        };
        if (retryAfterSeconds) res.setHeader('Retry-After', retryAfterSeconds);
      }
      throw error;
    }
  }
  @Public()
  @Post('staff-sign-in/sms/confirm')
  @Header('Cache-Control', 'no-store')
  staffSmsConfirm(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffFirstFactor(res, (verified) =>
      this.phoneSignIn.confirmStaff(body, verified),
    );
  }
  @Public()
  @Post('staff-sign-in/confirm')
  @Header('Cache-Control', 'no-store')
  staffConfirm(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffConfirm(body, res);
  }
  @Public() @Post('phone-sign-in') async requestPhoneSignIn(
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      return await this.phoneSignIn.request(
        body,
        key,
        false,
        trustedRequestIp(req),
      );
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const data = error.getResponse() as { retryAfterSeconds?: number };
        if (data.retryAfterSeconds)
          res.setHeader('Retry-After', data.retryAfterSeconds);
      }
      throw error;
    }
  }
  @Public() @Post('phone-sign-in/confirm') async confirmPhoneSignIn(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const result = await this.phoneSignIn.confirm(body, (sql, userId) =>
      this.auth.issueSession(sql, userId, res.req, true),
    );
    return result.kind === 'signup'
      ? result
      : {
          kind: 'session' as const,
          ...this.auth.respondSession(res, result.session),
        };
  }
  @Public()
  @Post('phone-sign-in/delivery')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  phoneSignInDelivery(@Body() body: unknown) {
    return this.phoneSignIn.deliveryStatus(body);
  }
  @Public() @Post('phone-sign-in/register') registerPhoneSignIn(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.auth.registerWithPhone(body, this.phoneSignIn, res);
  }
  @Post('phone-sign-in/enroll') enrollPhoneSignIn(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.auth.enrollPhoneSignIn(actor, body, this.phoneSignIn);
  }
  @Post('document-acceptance') acceptDocuments(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.acceptDocuments(actor, body);
  }
  @Get('me') me(@CurrentActor() actor: Actor) {
    return this.auth.me(actor);
  }
  @Post('password') async password(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.respondSession(
      res,
      await this.auth.changePassword(actor, body, res.req),
    );
  }
  @Get('csrf') csrf(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.origin && req.headers.origin !== loadConfig().WEB_ORIGIN)
      throw new ForbiddenException('Origin rejected');
    if (!req.csrfRecoveryToken) throw new UnauthorizedException();
    res.setHeader('Cache-Control', 'no-store');
    return { csrfToken: req.csrfRecoveryToken };
  }
  @Post('logout') logout(
    @CurrentActor() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logout(actor, false, res);
  }
  @Post('logout-all')
  @Header('Cache-Control', 'private, no-store')
  logoutAll(
    @CurrentActor() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logout(actor, true, res);
  }
  @Get('last-login')
  @Header('Cache-Control', 'private, no-store')
  lastLogin(@CurrentActor() actor: Actor) {
    return this.auth.lastLogin(actor);
  }
  @Get('sessions') sessions(@CurrentActor() actor: Actor) {
    return this.auth.sessions(actor);
  }
  @Delete('sessions/:id') revoke(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.auth.revoke(actor, id);
  }
  @Post('email-change') changeEmail(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.requestEmailChange(actor, body);
  }
  @Post('email-change/resend') resendEmailChange(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.emailChanges.resend(actor, body);
  }
  @Delete('email-change') cancelEmailChange(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.emailChanges.cancel(actor, body);
  }
  @Post('email-change/confirm') confirmEmailChange(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.emailChanges.confirm(actor, body);
  }
  @Post('verification/email') email(@CurrentActor() actor: Actor) {
    return this.auth.request({}, 'email', actor);
  }
  @Public() @Post('verification/email/confirm') confirmEmail(
    @Body() body: unknown,
  ) {
    return this.auth.confirm(body, 'email');
  }
  @Get('verification/phone/capabilities') phoneCapabilities(
    @CurrentActor() actor: Actor,
  ) {
    return this.otp.capabilities(actor);
  }
  @Post('verification/phone/otp') async phoneOtp(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.otp.request(actor, body, key, trustedRequestIp(req));
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const data = error.getResponse() as { retryAfterSeconds?: number };
        if (data.retryAfterSeconds)
          res.setHeader('Retry-After', data.retryAfterSeconds);
      }
      throw error;
    }
  }
  @Post('verification/phone/otp/confirm') phoneOtpConfirm(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.otp.confirm(actor, body);
  }
  @Get('verification/phone/otp/:id/delivery')
  @Header('Cache-Control', 'private, no-store')
  phoneOtpDelivery(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.otp.deliveryStatus(actor, id);
  }
  @Post('verification/phone') async phone(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.auth.requestPhone(actor, body, trustedRequestIp(req));
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const data = error.getResponse() as { retryAfterSeconds?: number };
        if (data.retryAfterSeconds)
          res.setHeader('Retry-After', data.retryAfterSeconds);
      }
      throw error;
    }
  }
  @Post('verification/phone/confirm') confirmPhone(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.auth.confirm(body, 'phone', actor);
  }
  @Public() @Post('password-reset') reset(@Body() body: unknown) {
    return this.auth.request(body, 'reset');
  }
  @Public() @Get('password-reset/capabilities') recoveryCapabilities(
    @Res({ passthrough: true }) res: Response,
  ) {
    const config = loadConfig();
    const recovery = passwordRecoveryCodeCapabilities(config);
    res.setHeader('Cache-Control', 'no-store');
    return {
      smsAvailable: phoneSignInAvailable(config),
      emailAvailable: emailSignInAvailable(config),
      recoveryEmailAvailable: recovery.emailAvailable,
      recoverySmsAvailable: recovery.smsAvailable,
      resetLinkAvailable: Boolean(
        config.VERIFICATION_GATEWAY_URL || config.RESET_SMTP_ENABLED === 'true',
      ),
    };
  }
  @Public() @Post('password-reset/confirm') confirmReset(
    @Body() body: unknown,
  ) {
    return this.auth.confirm(body, 'reset');
  }
}
@Module({
  controllers: [
    AuthController,
    EmailVerificationController,
    StaffTotpController,
    ContactSettingsController,
    PasswordRecoveryController,
  ],
  providers: [
    AuthService,
    SessionLoginCleanup,
    ContactSettingsService,
    PhoneOtpService,
    PhoneSignInService,
    NotificoreSmsWorker,
    EmailSignInService,
    EmailVerificationService,
    PasswordRecoveryService,
    { provide: PasswordRecoveryMail, useClass: ConfiguredPasswordRecoveryMail },
    { provide: EmailSignInDelivery, useClass: ConfiguredEmailSignInDelivery },
    { provide: PhoneOtpDelivery, useClass: ConfiguredPhoneOtpDelivery },
    { provide: VerificationDelivery, useClass: ConfiguredDelivery },
  ],
  exports: [AuthService],
})
export class AuthModule {}
