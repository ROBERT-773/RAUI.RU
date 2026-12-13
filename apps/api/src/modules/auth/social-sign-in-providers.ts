import { createHash, createPublicKey, verify } from 'node:crypto';

export const socialProviderNames = ['vk', 'telegram', 'google'] as const;
export type SocialProvider = (typeof socialProviderNames)[number];

type OidcProvider = {
  id: 'telegram' | 'google';
  clientId: string;
  clientSecret: string;
  authorization: string;
  tokenUrl: string;
  jwks: string;
  issuers: readonly string[];
};
type VkProvider = {
  id: 'vk';
  clientId: string;
  authorization: string;
  tokenUrl: string;
  userInfo: string;
};
export type ProviderConfig = OidcProvider | VkProvider;
export type ExternalProfile = {
  subject: string;
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
  picture: string | null;
  suggestedEmail: string | null;
};

export type OAuthTransaction = {
  state: string;
  verifier: string;
  nonce: string;
  callback: string;
};

function clientSecret(value: string | undefined) {
  return value && /^[\x21-\x7e]{16,512}$/.test(value) ? value : null;
}

export function socialProviderConfig(
  id: SocialProvider,
  env = process.env,
): ProviderConfig | null {
  if (env.SOCIAL_SIGN_IN_ENABLED !== 'true') return null;
  if (id === 'google') {
    const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
    const secret = clientSecret(env.GOOGLE_OAUTH_CLIENT_SECRET);
    if (
      !clientId ||
      !/^[a-z0-9._-]{3,180}\.apps\.googleusercontent\.com$/.test(clientId) ||
      !secret
    )
      return null;
    return {
      id,
      clientId,
      clientSecret: secret,
      authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      jwks: 'https://www.googleapis.com/oauth2/v3/certs',
      issuers: ['https://accounts.google.com', 'accounts.google.com'],
    };
  }
  if (id === 'telegram') {
    const clientId = env.TELEGRAM_OIDC_CLIENT_ID;
    const secret = clientSecret(env.TELEGRAM_OIDC_CLIENT_SECRET);
    if (!clientId || !/^[1-9]\d{0,19}$/.test(clientId) || !secret) return null;
    return {
      id,
      clientId,
      clientSecret: secret,
      authorization: 'https://oauth.telegram.org/auth',
      tokenUrl: 'https://oauth.telegram.org/token',
      jwks: 'https://oauth.telegram.org/.well-known/jwks.json',
      issuers: ['https://oauth.telegram.org'],
    };
  }
  const clientId = env.VK_ID_APP_ID;
  return clientId && /^[1-9]\d{0,15}$/.test(clientId)
    ? {
        id: 'vk',
        clientId,
        authorization: 'https://id.vk.ru/authorize',
        tokenUrl: 'https://id.vk.ru/oauth2/auth',
        userInfo: 'https://id.vk.ru/oauth2/user_info',
      }
    : null;
}

export function authorizationUrl(
  provider: ProviderConfig,
  attempt: OAuthTransaction,
) {
  const url = new URL(provider.authorization);
  url.search = new URLSearchParams({
    client_id: provider.clientId,
    redirect_uri: attempt.callback,
    response_type: 'code',
    state: attempt.state,
    code_challenge: createHash('sha256')
      .update(attempt.verifier)
      .digest('base64url'),
    code_challenge_method: provider.id === 'vk' ? 's256' : 'S256',
    ...(provider.id === 'vk'
      ? {}
      : {
          scope:
            provider.id === 'google'
              ? 'openid profile email'
              : 'openid profile',
          nonce: attempt.nonce,
        }),
  }).toString();
  return url.href;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_provider_data');
  return value as Record<string, unknown>;
}

function compactPart(value: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_id_token');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value)
    throw new Error('invalid_id_token');
  return bytes;
}

function safeName(value: unknown) {
  if (typeof value !== 'string' || value.length > 300) return null;
  const name = value
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .replace(/\s+/gu, ' ');
  return name && name.length <= 100 ? name : null;
}

export function socialPicture(
  provider: SocialProvider,
  picture: unknown,
): string | null {
  if (typeof picture !== 'string' || picture.length > 1500) return null;
  try {
    const url = new URL(picture);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return null;
    const hosts: Record<SocialProvider, RegExp> = {
      google: /^lh[3-6]\.googleusercontent\.com$/,
      telegram: /^cdn(?:[1-9][0-9]?)?\.telesco\.pe$/,
      vk: /^sun\d+(?:-\d+)?\.userapi\.com$/,
    };
    return hosts[provider].test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function profile(
  provider: SocialProvider,
  subject: string,
  given: unknown,
  family: unknown,
  name: unknown,
  picture: unknown,
  suggestedEmail: string | null = null,
): ExternalProfile {
  const givenName = safeName(given);
  const familyName = safeName(family);
  return {
    subject,
    givenName,
    familyName,
    displayName:
      safeName(name) ??
      safeName([givenName, familyName].filter(Boolean).join(' ')),
    picture: socialPicture(provider, picture),
    suggestedEmail,
  };
}

export function verifySocialIdToken(
  provider: OidcProvider,
  encoded: string,
  nonce: string,
  jwks: unknown,
  now = Math.floor(Date.now() / 1000),
) {
  if (encoded.length > 16_384) throw new Error('invalid_id_token');
  const parts = encoded.split('.');
  if (parts.length !== 3) throw new Error('invalid_id_token');
  const [head, payload, signature] = parts as [string, string, string];
  const header = object(JSON.parse(compactPart(head).toString('utf8')));
  if (
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    header.kid.length > 128 ||
    'crit' in header ||
    'jku' in header ||
    'x5u' in header
  )
    throw new Error('invalid_id_token');
  const { keys } = object(jwks);
  const matching = Array.isArray(keys)
    ? keys
        .map(object)
        .filter(
          (key) =>
            key.kid === header.kid &&
            key.kty === 'RSA' &&
            (key.use === 'sig' || key.use === undefined) &&
            (key.alg === 'RS256' || key.alg === undefined),
        )
    : [];
  const key = matching[0];
  if (
    matching.length !== 1 ||
    typeof key?.n !== 'string' ||
    typeof key.e !== 'string' ||
    !/^[A-Za-z0-9_-]{342,1400}$/.test(key.n) ||
    !/^[A-Za-z0-9_-]{2,12}$/.test(key.e)
  )
    throw new Error('invalid_id_token_key');
  const publicKey = createPublicKey({
    format: 'jwk',
    key: { kty: 'RSA', n: key.n, e: key.e },
  });
  if (
    !verify(
      'RSA-SHA256',
      Buffer.from(`${head}.${payload}`, 'ascii'),
      publicKey,
      compactPart(signature),
    )
  )
    throw new Error('invalid_id_token_signature');
  const claims = object(JSON.parse(compactPart(payload).toString('utf8')));
  if (
    typeof claims.iss !== 'string' ||
    !provider.issuers.includes(claims.iss) ||
    claims.aud !== provider.clientId ||
    (claims.azp !== undefined && claims.azp !== provider.clientId) ||
    claims.nonce !== nonce ||
    typeof claims.exp !== 'number' ||
    !Number.isSafeInteger(claims.exp) ||
    claims.exp <= now ||
    typeof claims.iat !== 'number' ||
    !Number.isSafeInteger(claims.iat) ||
    claims.iat > now + 30 ||
    claims.iat < now - 600 ||
    (claims.nbf !== undefined &&
      (typeof claims.nbf !== 'number' ||
        !Number.isSafeInteger(claims.nbf) ||
        claims.nbf > now)) ||
    typeof claims.sub !== 'string' ||
    !/^[\x21-\x7e]{1,255}$/.test(claims.sub)
  )
    throw new Error('invalid_id_token_claims');
  return profile(
    provider.id,
    claims.sub,
    claims.given_name,
    claims.family_name,
    claims.name,
    claims.picture,
    provider.id === 'google' &&
      claims.email_verified === true &&
      typeof claims.email === 'string' &&
      claims.email.length <= 254 &&
      /^[^\s@\p{Cc}\p{Cf}]+@[^\s@\p{Cc}\p{Cf}]+\.[^\s@\p{Cc}\p{Cf}]+$/u.test(
        claims.email,
      )
      ? claims.email.toLowerCase()
      : null,
  );
}

async function providerJson(
  fetcher: typeof fetch,
  url: URL | string,
  init: RequestInit = {},
) {
  const response = await fetcher(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
  });
  if (
    !response.ok ||
    !response.headers
      .get('content-type')
      ?.toLowerCase()
      .startsWith('application/json') ||
    !response.body
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('provider_unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 65_536) {
      await reader.cancel().catch(() => undefined);
      throw new Error('invalid_provider_data');
    }
    chunks.push(value);
  }
  return object(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

function vkSubject(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return String(value);
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)
    ? value
    : null;
}

export async function exchangeSocialCode(
  provider: ProviderConfig,
  attempt: OAuthTransaction,
  response: { code: string; deviceId?: string },
  fetcher = fetch,
): Promise<ExternalProfile> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: response.code,
    redirect_uri: attempt.callback,
    client_id: provider.clientId,
    code_verifier: attempt.verifier,
  });
  if (provider.id === 'vk') {
    if (!response.deviceId) throw new Error('vk_device_required');
    const url = new URL(provider.tokenUrl);
    url.search = new URLSearchParams({
      grant_type: 'authorization_code',
      redirect_uri: attempt.callback,
      client_id: provider.clientId,
      code_verifier: attempt.verifier,
      state: attempt.state,
      device_id: response.deviceId,
    }).toString();
    const token = await providerJson(fetcher, url, {
      method: 'POST',
      body: new URLSearchParams({ code: response.code }),
    });
    const subject = vkSubject(token.user_id);
    if (
      token.state !== attempt.state ||
      typeof token.access_token !== 'string' ||
      token.access_token.length > 4096 ||
      !token.access_token ||
      !subject
    )
      throw new Error('invalid_vk_token');
    const userInfo = new URL(provider.userInfo);
    userInfo.searchParams.set('client_id', provider.clientId);
    const data = await providerJson(fetcher, userInfo, {
      method: 'POST',
      body: new URLSearchParams({ access_token: token.access_token }),
    });
    const user = object(data.user);
    if (vkSubject(user.user_id) !== subject)
      throw new Error('invalid_vk_profile');
    return profile(
      provider.id,
      subject,
      user.first_name,
      user.last_name,
      null,
      user.avatar,
    );
  }
  const headers: Record<string, string> = {};
  if (provider.id === 'telegram')
    headers.Authorization = `Basic ${Buffer.from(`${provider.clientId}:${provider.clientSecret}`).toString('base64')}`;
  else body.set('client_secret', provider.clientSecret);
  const token = await providerJson(fetcher, provider.tokenUrl, {
    method: 'POST',
    headers,
    body,
  });
  if (typeof token.id_token !== 'string')
    throw new Error('invalid_provider_data');
  return verifySocialIdToken(
    provider,
    token.id_token,
    attempt.nonce,
    await providerJson(fetcher, provider.jwks),
  );
}
