import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '../../../../../lib/backend';

const authorizationEndpoints = {
  vk: 'https://id.vk.ru/authorize',
  telegram: 'https://oauth.telegram.org/auth',
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
} as const;
type Provider = keyof typeof authorizationEndpoints;
const forwardedCookie = /^raui_(?:session|social_flow|social_profile)=/;

function isProvider(provider: string): provider is Provider {
  return Object.hasOwn(authorizationEndpoints, provider);
}

function navigation(url: URL, result?: Response) {
  const response = NextResponse.redirect(url, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  for (const cookie of result?.headers.getSetCookie() ?? []) {
    if (forwardedCookie.test(cookie))
      response.headers.append('Set-Cookie', cookie);
  }
  return response;
}

function authorizationDestination(provider: Provider, value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    if (
      !url.username &&
      !url.password &&
      !url.hash &&
      url.origin + url.pathname === authorizationEndpoints[provider]
    )
      return url;
  } catch {
    // Unknown or malformed provider URL.
  }
  return null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string; step: string }> },
) {
  const { provider, step } = await params;
  const origin = process.env.WEB_ORIGIN ?? request.nextUrl.origin;
  const failure = new URL('/account?social=failed', origin);
  if (!isProvider(provider) || !['start', 'callback'].includes(step))
    return navigation(failure);
  const headers = new Headers();
  const cookies = request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .filter((value) => forwardedCookie.test(value))
    .join('; ');
  if (cookies) headers.set('cookie', cookies);

  let upstream: Response | undefined;
  try {
    if (step === 'start') {
      const source = request.headers.get('sec-fetch-site');
      const mode = request.headers.get('sec-fetch-mode');
      if (
        (source && source !== 'same-origin' && source !== 'none') ||
        (mode && mode !== 'navigate') ||
        request.nextUrl.search
      )
        return navigation(failure);
      headers.set('origin', origin);
      upstream = await backendFetch(
        `/v1/auth/social/${provider}/start`,
        request.headers,
        { method: 'POST', headers },
      );
      if (!upstream.ok) return navigation(failure);
      const { authorizationUrl } = (await upstream.json()) as {
        authorizationUrl?: unknown;
      };
      return navigation(
        authorizationDestination(provider, authorizationUrl) ?? failure,
        upstream,
      );
    }

    const query = new URLSearchParams();
    for (const key of ['state', 'code', 'error', 'device_id']) {
      const values = request.nextUrl.searchParams.getAll(key);
      if (values.length > 1 || (values[0]?.length ?? 0) > 2048)
        return navigation(failure);
      if (values[0]) query.set(key, values[0]);
    }
    if (!query.has('state') || (!query.has('code') && !query.has('error')))
      return navigation(failure);
    const agent = request.headers.get('user-agent');
    if (query.has('code') && agent)
      headers.set('user-agent', agent.slice(0, 512));
    upstream = await backendFetch(
      `/v1/auth/social/${provider}/callback?${query}`,
      request.headers,
      { headers, signal: AbortSignal.timeout(17_000) },
    );
    if (!upstream.ok) return navigation(failure, upstream);
    const { status } = (await upstream.json()) as { status?: unknown };
    const path =
      status === 'signed-in'
        ? '/account?social=profile-ready'
        : status === 'profile-ready'
          ? '/account?action=register&social=profile-ready'
          : failure;
    return navigation(new URL(path, origin), upstream);
  } catch {
    return navigation(failure, upstream);
  }
}
