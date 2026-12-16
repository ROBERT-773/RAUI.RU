import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { statisticsFramePath } from './lib/metrika';
import { contentSecurityPolicy } from './lib/security';
import { backendFetch } from './lib/backend';

const staffHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
function staffRedirect(request: NextRequest, path: '/account' | '/admin') {
  return NextResponse.redirect(
    new URL(path, process.env.SITE_URL || request.url),
    { status: 303, headers: staffHeaders },
  );
}
async function guardStaff(request: NextRequest) {
  const entry = request.nextUrl.pathname === '/admin/login';
  const session = request.cookies.get('raui_session')?.value;
  if (!session || !/^[A-Za-z0-9_-]{43}$/.test(session))
    return entry ? null : staffRedirect(request, '/account');
  try {
    const r = await backendFetch(
      '/v1/auth/staff-totp/status',
      request.headers,
      {
        headers: { cookie: 'raui_session=' + session },
      },
    );
    if (r.status === 401)
      return entry ? null : staffRedirect(request, '/account');
    if (r.status === 403)
      return new NextResponse('Доступ запрещён', {
        status: 403,
        headers: staffHeaders,
      });
    if (r.status === 428) return staffRedirect(request, '/account');
    if (r.status === 429)
      return new NextResponse(
        'Слишком много запросов. Повторите попытку позже.',
        {
          status: 429,
          headers: {
            ...staffHeaders,
            'Retry-After': r.headers.get('Retry-After') ?? '60',
          },
        },
      );
    if (r.status !== 200) throw new Error('Access check unavailable');
    const status = (await r.json()) as {
      required: boolean;
      assuredUntil: string | null;
    };
    if (
      entry &&
      (status.required === false ||
        (status.assuredUntil && Date.parse(status.assuredUntil) > Date.now()))
    )
      return staffRedirect(request, '/admin');
    return null;
  } catch {
    return new NextResponse(
      'Сервис временно недоступен. Обновите страницу через минуту.',
      {
        status: 503,
        headers: { ...staffHeaders, 'Retry-After': '60' },
      },
    );
  }
}
export async function proxy(request: NextRequest) {
  // The isolated statistics document supplies its own, narrower CSP.
  if (request.nextUrl.pathname === statisticsFramePath)
    return NextResponse.next();
  const path = request.nextUrl.pathname;
  const staff =
    (path === '/admin' || path.startsWith('/admin/')) &&
    path !== '/admin/preview' &&
    path !== '/admin/overview';
  if (staff) {
    const refused = await guardStaff(request);
    if (refused) return refused;
  }
  const nonce = randomBytes(16).toString('base64');
  const csp = contentSecurityPolicy(nonce, {
    ...(process.env.NEXT_PUBLIC_MAP_TILE_URL
      ? { tileUrl: process.env.NEXT_PUBLIC_MAP_TILE_URL }
      : {}),
    development: process.env.NODE_ENV === 'development',
    https: process.env.DEPLOYMENT_ENV === 'production',
  });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } });
  if (path === '/support/status') {
    // Apply before the first stylesheet or script is requested.
    response.headers.set('Referrer-Policy', 'no-referrer');
  }
  if (staff)
    for (const [name, value] of Object.entries(staffHeaders))
      response.headers.set(name, value);
  response.headers.set('Content-Security-Policy', csp);
  return response;
}
export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|health|robots.txt|sitemap.xml).*)',
  ],
};
