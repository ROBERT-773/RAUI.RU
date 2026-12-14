import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  CurrentActor,
  Public,
  hash,
  parse,
  passwordHash,
  token,
  uuid,
  type Actor,
} from '../../common/security';
import { isProduction, loadConfig } from '../../config';
import { Audit } from '../audit/audit';
import { Database } from '../database/database';
import { AuthModule, AuthService, registerSchema } from './auth';
import { hasStaffAccess, registrationEmailSchema } from './email-change';
import { lockPhoneOtpActor } from './phone-otp';
import { socialAvatar } from './social-sign-in-avatar';
import {
  authorizationUrl,
  exchangeSocialCode,
  socialProviderConfig,
  socialProviderNames,
  type ExternalProfile,
  type SocialProvider,
} from './social-sign-in-providers';

const flowCookie = 'raui_social_flow';
const profileCookie = 'raui_social_profile';
const callbackInput = z
  .object({
    state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    code: z
      .string()
      .regex(/^[\x21-\x7e]{1,2048}$/)
      .optional(),
    device_id: z
      .string()
      .regex(/^[A-Za-z0-9_.-]{1,256}$/)
      .optional(),
    error: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional(),
  })
  .refine(({ code, error }) => Boolean(code) !== Boolean(error));
export const socialLinkInput = z.strictObject({ expectedUserId: uuid });
export const socialRegistrationInput = registerSchema.omit({ password: true });
const providerName = z.enum(socialProviderNames);

type ProfileRow = {
  provider: SocialProvider;
  subject: string;
  given_name: string | null;
  family_name: string | null;
  display_name: string | null;
  picture: string | null;
  suggested_email?: string | null;
  linked?: boolean;
};

function cookie(headers: Request['headers'], key: string) {
  const found = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${key}=`));
  const value = found?.length === 1 ? found[0]!.slice(key.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function cookieOptions() {
  return {
    path: '/',
    httpOnly: true,
    secure: isProduction(loadConfig()),
    sameSite: 'lax' as const,
  };
}

function callback(provider: SocialProvider) {
  return new URL(
    `/account/social/${provider}/callback`,
    loadConfig().WEB_ORIGIN,
  ).href;
}

function lookupProfile(row: ProfileRow) {
  return {
    provider: row.provider,
    givenName: row.given_name,
    familyName: row.family_name,
    displayName: row.display_name,
    avatarPath: row.picture ? '/api/v1/auth/social/profile-avatar' : null,
    suggestedEmail: row.suggested_email ?? null,
    linked: row.linked === true,
  };
}

@Injectable()
export class SocialSignInService {
  constructor(
    private readonly db: Database,
    private readonly auth: AuthService,
    private readonly audit: Audit,
  ) {}

  capabilities() {
    return {
      providers: socialProviderNames.filter((provider) =>
        socialProviderConfig(provider),
      ),
    };
  }

  async start(provider: SocialProvider, res: Response) {
    const config = socialProviderConfig(provider);
    if (!config) throw new NotFoundException();
    const state = token();
    const browser = token();
    const verifier = token();
    const nonce = token();
    await this.db.transaction(async (sql) => {
      await sql.query(
        'DELETE FROM auth_social_flows WHERE state_digest IN (SELECT state_digest FROM auth_social_flows WHERE expires_at<=clock_timestamp() LIMIT 30)',
      );
      await sql.query(
        'DELETE FROM auth_social_profiles WHERE proof_digest IN (SELECT proof_digest FROM auth_social_profiles WHERE expires_at<=clock_timestamp() LIMIT 30)',
      );
      await sql.query(
        `INSERT INTO auth_social_flows(state_digest,browser_digest,provider,verifier,nonce,expires_at)
         VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '10 minutes')`,
        [hash(state), hash(browser), provider, verifier, nonce],
      );
    });
    res.clearCookie(profileCookie, cookieOptions());
    res.cookie(flowCookie, browser, { ...cookieOptions(), maxAge: 600_000 });
    return {
      authorizationUrl: authorizationUrl(config, {
        state,
        verifier,
        nonce,
        callback: callback(provider),
      }),
    };
  }

  async complete(
    provider: SocialProvider,
    input: z.infer<typeof callbackInput>,
    req: Request,
    res: Response,
  ) {
    const configuration = socialProviderConfig(provider);
    const browser = cookie(req.headers, flowCookie);
    if (!configuration || !browser) return { status: 'failed' };
    const [flow] = await this.db.rows<{ verifier: string; nonce: string }>(
      `DELETE FROM auth_social_flows WHERE state_digest=$1 AND browser_digest=$2
       AND provider=$3 AND expires_at>clock_timestamp() RETURNING verifier,nonce`,
      [hash(input.state), hash(browser), provider],
    );
    if (!flow) return { status: 'failed' };
    res.clearCookie(flowCookie, cookieOptions());
    if (!input.code) return { status: 'failed' };

    let profile: ExternalProfile;
    try {
      profile = await exchangeSocialCode(
        configuration,
        {
          state: input.state,
          verifier: flow.verifier,
          nonce: flow.nonce,
          callback: callback(provider),
        },
        {
          code: input.code,
          ...(input.device_id && { deviceId: input.device_id }),
        },
      );
    } catch {
      return { status: 'failed' };
    }
    const proof = token();
    const currentSession = cookie(req.headers, 'raui_session');
    const result = await this.db.transaction(async (sql) => {
      const [linked] = await this.db.rows<{ user_id: string }>(
        'SELECT user_id FROM auth_social_identities WHERE provider=$1 AND subject=$2',
        [provider, profile.subject],
        sql,
      );
      if (linked) {
        const [eligible] = await this.db.rows<{ id: string }>(
          `SELECT u.id FROM users u WHERE u.id=$1 AND u.active
           AND u.registration_approval_state IN ('pending','approved') AND NOT (${hasStaffAccess}) FOR NO KEY UPDATE`,
          [linked.user_id],
          sql,
        );
        if (!eligible) return null;
        if (currentSession) {
          const [current] = await this.db.rows<{ user_id: string }>(
            "SELECT user_id FROM sessions WHERE token_hash IN ($1,'staff:v1:' || $1::text) AND revoked_at IS NULL AND expires_at>clock_timestamp()",
            [hash(currentSession)],
            sql,
          );
          if (current && current.user_id !== eligible.id) return null;
        }
      }
      await sql.query(
        `INSERT INTO auth_social_profiles(proof_digest,provider,subject,given_name,family_name,display_name,picture,signed_in_user_id,suggested_email,expires_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp()+interval '15 minutes')`,
        [
          hash(proof),
          provider,
          profile.subject,
          profile.givenName,
          profile.familyName,
          profile.displayName,
          profile.picture,
          linked?.user_id ?? null,
          linked
            ? null
            : (registrationEmailSchema.safeParse(profile.suggestedEmail).data ??
              null),
        ],
      );
      return {
        session: linked
          ? await this.auth.issueSession(sql, linked.user_id, req)
          : null,
      };
    });
    if (!result) return { status: 'failed' };
    res.cookie(profileCookie, proof, { ...cookieOptions(), maxAge: 900_000 });
    if (!result.session) return { status: 'profile-ready' };
    this.auth.respondSession(res, result.session);
    return { status: 'signed-in' };
  }

  private async profileRow(req: Request) {
    const proof = cookie(req.headers, profileCookie);
    if (!proof) return null;
    const session = cookie(req.headers, 'raui_session');
    const [row] = await this.db.rows<ProfileRow>(
      `SELECT p.provider,p.subject,p.given_name,p.family_name,p.display_name,p.picture,
              p.signed_in_user_id IS NOT NULL AS linked,
              CASE WHEN p.signed_in_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.email=p.suggested_email)
                THEN p.suggested_email END AS suggested_email FROM auth_social_profiles p
       WHERE p.proof_digest=$1 AND p.expires_at>clock_timestamp() AND
         (p.signed_in_user_id IS NULL OR EXISTS (SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
            WHERE s.user_id=p.signed_in_user_id AND s.token_hash IN ($2,'staff:v1:' || $2::text) AND s.revoked_at IS NULL
              AND s.expires_at>clock_timestamp() AND u.active AND u.registration_approval_state<>'rejected' AND NOT (${hasStaffAccess})))`,
      [hash(proof), session ? hash(session) : null],
    );
    return row && socialProviderConfig(row.provider) ? row : null;
  }

  async profile(req: Request) {
    const row = await this.profileRow(req);
    return { profile: row ? lookupProfile(row) : null };
  }

  async avatar(req: Request) {
    const row = await this.profileRow(req);
    return row ? socialAvatar(row.provider, row.picture) : null;
  }

  async register(body: unknown, req: Request, res: Response) {
    const input = parse(socialRegistrationInput, body);
    const proof = cookie(req.headers, profileCookie);
    if (!proof) throw new NotFoundException();
    const currentSession = cookie(req.headers, 'raui_session');
    const session = await this.db.transaction(async (sql) => {
      if (currentSession) {
        const current = await sql.query(
          `SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
           WHERE s.token_hash IN ($1,'staff:v1:' || $1::text) AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.active`,
          [hash(currentSession)],
        );
        if (current.rowCount)
          throw new ConflictException('Account already signed in');
      }
      const [profile] = await this.db.rows<
        Pick<ProfileRow, 'provider' | 'subject'>
      >(
        `SELECT provider,subject FROM auth_social_profiles WHERE proof_digest=$1
         AND expires_at>clock_timestamp() AND signed_in_user_id IS NULL FOR UPDATE`,
        [hash(proof)],
        sql,
      );
      if (!profile || !socialProviderConfig(profile.provider))
        throw new NotFoundException();

      // The user can set a password through ordinary verified-address recovery.
      const user = await this.auth.createPendingUser(
        sql,
        input,
        await passwordHash(token()),
      );
      const identity = await sql.query(
        'INSERT INTO auth_social_identities(provider,subject,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [profile.provider, profile.subject, user.id],
      );
      if (!identity.rowCount)
        throw new ConflictException('Social identity already linked');
      await sql.query(
        'UPDATE auth_social_profiles SET signed_in_user_id=$2,suggested_email=NULL WHERE proof_digest=$1',
        [hash(proof), user.id],
      );
      await this.audit.record(
        sql,
        user.id,
        'auth.social.linked',
        'user',
        user.id,
        { provider: profile.provider },
      );
      return this.auth.issueSession(sql, user.id, req);
    });
    const verificationDelivery = await this.auth.sendRegistrationEmail(
      session.user,
    );
    return { ...this.auth.respondSession(res, session), verificationDelivery };
  }

  async link(actor: Actor, expectedUserId: string, req: Request) {
    if (actor.id !== expectedUserId)
      throw new ConflictException('Account changed');
    const proof = cookie(req.headers, profileCookie);
    if (!proof) throw new NotFoundException();
    const linked = await this.db.transaction(async (sql) => {
      await lockPhoneOtpActor(sql, actor);
      const staff = await sql.query(
        `SELECT 1 FROM users u WHERE u.id=$1 AND (${hasStaffAccess})`,
        [actor.id],
      );
      if (staff.rowCount) throw new ForbiddenException();
      const [profile] = await this.db.rows<ProfileRow>(
        `UPDATE auth_social_profiles SET signed_in_user_id=$2,suggested_email=NULL
         WHERE proof_digest=$1 AND expires_at>clock_timestamp() AND signed_in_user_id IS NULL
         RETURNING provider,subject,given_name,family_name,display_name,picture`,
        [hash(proof), actor.id],
        sql,
      );
      if (!profile || !socialProviderConfig(profile.provider))
        throw new NotFoundException();
      await sql.query(
        'INSERT INTO auth_social_identities(provider,subject,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [profile.provider, profile.subject, actor.id],
      );
      const result = await sql.query(
        'SELECT 1 FROM auth_social_identities WHERE provider=$1 AND subject=$2 AND user_id=$3',
        [profile.provider, profile.subject, actor.id],
      );
      if (!result.rowCount)
        throw new ConflictException('Social identity already linked');
      await this.audit.record(
        sql,
        actor.id,
        'auth.social.linked',
        'user',
        actor.id,
        { provider: profile.provider },
      );
      return { provider: profile.provider };
    });
    return linked;
  }
}

@Controller('v1/auth/social')
class SocialSignInController {
  constructor(private readonly social: SocialSignInService) {}

  @Public() @Get('capabilities') capabilities() {
    return this.social.capabilities();
  }

  @Public() @Post(':provider/start') start(
    @Param('provider') rawProvider: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.origin !== loadConfig().WEB_ORIGIN)
      throw new ForbiddenException();
    return this.social.start(parse(providerName, rawProvider), res);
  }

  @Public() @Get(':provider/callback') finish(
    @Param('provider') rawProvider: string,
    @Query() query: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.social.complete(
      parse(providerName, rawProvider),
      parse(callbackInput, query),
      req,
      res,
    );
  }

  @Public() @Get('profile') profile(@Req() req: Request) {
    return this.social.profile(req);
  }

  @Public() @Post('register') register(
    @Body() input: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.headers.origin !== loadConfig().WEB_ORIGIN)
      throw new ForbiddenException();
    return this.social.register(input, req, res);
  }

  @Public() @Get('profile-avatar') async avatar(
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const bytes = await this.social.avatar(req);
    if (!bytes) throw new NotFoundException();
    res.set({
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(bytes);
  }

  @Post('profile/link') link(
    @CurrentActor() actor: Actor,
    @Body() input: unknown,
    @Req() req: Request,
  ) {
    if (!actor) throw new UnauthorizedException();
    return this.social.link(
      actor,
      parse(socialLinkInput, input).expectedUserId,
      req,
    );
  }
}

@Module({
  imports: [AuthModule],
  controllers: [SocialSignInController],
  providers: [SocialSignInService],
})
export class SocialSignInModule {}
