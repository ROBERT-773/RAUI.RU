import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '../../../lib/backend';
const isUuid = (value: string | undefined) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value ?? '',
  );

function allowsAccount(path: string[], method: string) {
  const [, , resource, value, action] = path;
  const readOrCreate = method === 'GET' || method === 'POST';
  switch (resource) {
    case 'publication-quota':
      return path.length === 3 && method === 'GET';
    case 'preferences':
      return path.length === 3 && (method === 'GET' || method === 'PATCH');
    case 'collections':
      return (
        ['favorite', 'compare', 'recent'].includes(value ?? '') &&
        ((path.length === 4 && readOrCreate) ||
          (path.length === 5 && isUuid(action) && method === 'DELETE'))
      );
    case 'saved-searches':
      return (
        (path.length === 3 && readOrCreate) ||
        (path.length === 4 &&
          isUuid(value) &&
          (method === 'PATCH' || method === 'DELETE'))
      );
    case 'inquiries':
      return path.length === 4 && isUuid(value) && method === 'POST';
    case 'threads':
      return (
        (path.length === 3 && method === 'GET') ||
        (path.length === 5 &&
          isUuid(value) &&
          action === 'messages' &&
          readOrCreate)
      );
    case 'notifications':
      return (
        (path.length === 3 && method === 'GET') ||
        (path.length === 5 &&
          /^[1-9][0-9]{0,18}$/.test(value ?? '') &&
          action === 'read' &&
          method === 'POST')
      );
    case 'listing-subscriptions':
      return (
        (path.length === 3 && method === 'GET') ||
        (isUuid(value) &&
          method === 'POST' &&
          (path.length === 4 || (path.length === 5 && action === 'disable')))
      );
    default:
      return false;
  }
}

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  // HEAD follows GET permissions. Keep the original method for signing and forwarding.
  const routeMethod = request.method === 'HEAD' ? 'GET' : request.method;
  const phoneOtpPrefix =
    path.slice(0, 4).join('/') === 'v1/auth/verification/phone';
  const phoneOtpOperation =
    phoneOtpPrefix && ['capabilities', 'otp'].includes(path[4] ?? '');
  if (
    path.slice(0, 3).join('/') === 'v1/auth/staff-totp' &&
    !(
      path.length === 4 &&
      ((path[3] === 'status' && routeMethod === 'GET') ||
        (['enroll', 'activate', 'confirm'].includes(path[3] ?? '') &&
          routeMethod === 'POST'))
    )
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  if (
    phoneOtpOperation &&
    !(
      (path.length === 5 &&
        path[4] === 'capabilities' &&
        routeMethod === 'GET') ||
      (path.length === 5 && path[4] === 'otp' && routeMethod === 'POST') ||
      (path.length === 6 &&
        path[4] === 'otp' &&
        path[5] === 'confirm' &&
        routeMethod === 'POST')
    )
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const ownOrganizationsRoute =
    path[1] === 'organizations' &&
    ((path.length === 2 && ['GET', 'POST'].includes(routeMethod)) ||
      (path.length === 4 &&
        isUuid(path[2]) &&
        path[3] === 'members' &&
        ['GET', 'PATCH'].includes(routeMethod)));
  const propertyRoute =
    path[1] === 'properties' &&
    ((path.length === 2 && routeMethod === 'POST') ||
      (path.length === 3 &&
        isUuid(path[2]) &&
        ['GET', 'PATCH'].includes(routeMethod)));
  const regionsRoute =
    path[1] === 'regions' &&
    routeMethod === 'GET' &&
    (path.length === 2 ||
      (path.length === 4 &&
        /^[a-z][a-z0-9_]{0,49}$/.test(path[2] ?? '') &&
        path[3] === 'filters'));
  const accountRoute =
    path[1] === 'account' && allowsAccount(path, routeMethod);
  const searchRoute =
    path[1] === 'search' &&
    ((routeMethod === 'POST' &&
      (path.length === 2 ||
        (path.length === 3 && ['map', 'selection'].includes(path[2] ?? '')))) ||
      (routeMethod === 'GET' &&
        ((path.length === 3 &&
          [
            'sitemap',
            'region-counts',
            'professionals',
            'recent',
            'locations',
          ].includes(path[2] ?? '')) ||
          (path.length === 4 &&
            ((path[2] === 'sitemap' && path[3] === 'partitions') ||
              (path[2] === 'professionals' && isUuid(path[3])))))) ||
      (path[2] === 'professional-profile' &&
        ['GET', 'PATCH'].includes(routeMethod) &&
        (path.length === 3 ||
          (path.length === 5 && path[3] === 'agency' && isUuid(path[4])))));
  const moderationRoute =
    path[1] === 'admin' &&
    path[2] === 'moderation' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        ((path[4] === 'materials' && routeMethod === 'GET') ||
          (path[4] === 'decision' && routeMethod === 'POST'))) ||
      (path.length === 7 &&
        isUuid(path[3]) &&
        path[4] === 'media' &&
        isUuid(path[5]) &&
        ['thumb', 'small', 'large', 'avif'].includes(path[6] ?? '') &&
        routeMethod === 'GET'));
  const staffPermissionsRoute =
    path[1] === 'admin' &&
    path[2] === 'users' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 5 &&
        path[4] === 'permissions' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          path[3] ?? '',
        ) &&
        ['GET', 'PATCH'].includes(routeMethod)));
  const registrationRoute =
    path[1] === 'admin' &&
    path[2] === 'registration-approvals' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 4 && isUuid(path[3]) && routeMethod === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        routeMethod === 'POST'));
  if (
    path[0] !== 'v1' ||
    (!staffPermissionsRoute &&
      !registrationRoute &&
      !accountRoute &&
      !regionsRoute &&
      !searchRoute &&
      !propertyRoute &&
      !ownOrganizationsRoute &&
      !moderationRoute &&
      !['auth', 'listings', 'media', 'geo', 'catalog', 'categories'].includes(
        path[1] ?? '',
      )) ||
    path.some((s) => !/^[a-zA-Z0-9_-]+$/.test(s))
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const mutation = !['GET', 'HEAD'].includes(request.method);
  const csrfRecovery = path.join('/') === 'v1/auth/csrf';
  if (
    csrfRecovery &&
    ((request.headers.get('origin') !== null &&
      request.headers.get('origin') !==
        (process.env.WEB_ORIGIN ?? new URL(request.url).origin)) ||
      (request.headers.get('sec-fetch-site') !== null &&
        request.headers.get('sec-fetch-site') !== 'same-origin'))
  )
    return NextResponse.json({ message: 'Invalid origin' }, { status: 403 });
  if (
    mutation &&
    request.headers.get('origin') !==
      (process.env.WEB_ORIGIN ?? new URL(request.url).origin)
  )
    return NextResponse.json({ message: 'Invalid origin' }, { status: 403 });
  const headers = new Headers();
  for (const key of [
    'cookie',
    'content-type',
    'x-csrf-token',
    'idempotency-key',
  ]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (mutation)
    headers.set(
      'origin',
      process.env.WEB_ORIGIN ?? new URL(request.url).origin,
    );
  try {
    const target = '/' + path.join('/') + request.nextUrl.search;
    const response = await backendFetch(target, request.headers, {
      method: request.method,
      headers,
      ...(mutation ? { body: await request.arrayBuffer() } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const output = new NextResponse(response.body, {
      status: response.status,
      headers: {
        'Content-Type':
          response.headers.get('Content-Type') ?? 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
    for (const cookie of response.headers.getSetCookie())
      output.headers.append('Set-Cookie', cookie);
    return output;
  } catch {
    return NextResponse.json(
      { message: 'Service unavailable' },
      { status: 503 },
    );
  }
}
export const GET = proxy,
  HEAD = proxy,
  POST = proxy,
  PATCH = proxy,
  DELETE = proxy;
