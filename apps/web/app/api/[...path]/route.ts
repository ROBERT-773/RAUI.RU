import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '../../../lib/backend';
import { browserAuditEvents, validAuditQuery } from '../../../lib/admin-audit';
import {
  guestSessionProbeHeader,
  isBrowserSessionProbe,
} from '../../../lib/session-probe';

const sessionCreation = new Set([
  'v1/auth/login',
  'v1/auth/register',
  'v1/auth/password',
  'v1/auth/social/register',
  'v1/auth/organization-email-invitations/register',
  'v1/auth/email-sign-in/confirm',
  'v1/auth/phone-sign-in/confirm',
  'v1/auth/phone-sign-in/register',
  'v1/auth/staff-sign-in/confirm',
  'v1/auth/staff-sign-in/password',
  'v1/auth/staff-sign-in/sms/confirm',
]);
const securityRoutes = new Map([
  ['v1/auth/last-login', 'GET'],
  ['v1/auth/logout-all', 'POST'],
  ['v1/auth/verification/email/capabilities', 'GET'],
  ['v1/auth/verification/email/otp', 'POST'],
  ['v1/auth/verification/email/otp/confirm', 'POST'],
]);

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const endpoint = path.join('/');
  if (
    (securityRoutes.has(path.slice(0, 3).join('/')) ||
      securityRoutes.has(path.slice(0, 5).join('/'))) &&
    (request.nextUrl.search || securityRoutes.get(endpoint) !== request.method)
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const isUuid = (value: string | undefined) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value ?? '',
    );
  const prismPublic =
    !request.nextUrl.search &&
    ((endpoint === 'v1/prism/config' && request.method === 'GET') ||
      (['v1/prism/events', 'v1/prism/feedback'].includes(endpoint) &&
        request.method === 'POST'));
  const prismAdmin =
    endpoint === 'v1/admin/prism' &&
    !request.nextUrl.search &&
    ['GET', 'PUT'].includes(request.method);
  const publicListingEvent =
    request.method === 'POST' && endpoint === 'v1/analytics/public-events';
  const authenticatedListingEvent =
    request.method === 'POST' &&
    endpoint === 'v1/analytics/events' &&
    !request.nextUrl.search;
  const listingAnalyticsRoute =
    path.length === 4 &&
    path[1] === 'analytics' &&
    path[2] === 'listings' &&
    isUuid(path[3]) &&
    request.method === 'GET' &&
    !request.nextUrl.search;
  const publicApartmentPrices =
    request.method === 'POST' &&
    path.join('/') === 'v1/analytics/apartment-prices';
  const firstVisit =
    path.join('/') === 'v1/analytics/first-visit' &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const reviewQueue =
    path[1] === 'admin' &&
    path[2] === 'professional-reviews' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        request.method === 'POST'));
  const reviewAppeals =
    path[1] === 'admin' && path[2] === 'professional-review-appeals';
  const validAppealPage =
    !request.nextUrl.search ||
    (request.nextUrl.searchParams.size === 1 &&
      /^[1-9][0-9]{0,8}$/.test(request.nextUrl.searchParams.get('page') ?? ''));
  const reviewAppealRoute =
    reviewAppeals &&
    ((path.length === 3 && request.method === 'GET' && validAppealPage) ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        request.method === 'POST' &&
        !request.nextUrl.search));
  const phoneOtpPrefix =
    path.slice(0, 4).join('/') === 'v1/auth/verification/phone';
  const phoneOtpOperation =
    phoneOtpPrefix && ['capabilities', 'otp'].includes(path[4] ?? '');
  if (
    path.slice(0, 3).join('/') === 'v1/auth/staff-totp' &&
    !(
      path.length === 4 &&
      ((path[3] === 'status' && request.method === 'GET') ||
        (['enroll', 'activate', 'confirm'].includes(path[3] ?? '') &&
          request.method === 'POST'))
    )
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  if (
    phoneOtpOperation &&
    !(
      (path.length === 5 &&
        path[4] === 'capabilities' &&
        request.method === 'GET') ||
      (path.length === 5 && path[4] === 'otp' && request.method === 'POST') ||
      (path.length === 6 &&
        path[4] === 'otp' &&
        path[5] === 'confirm' &&
        request.method === 'POST') ||
      (path.length === 7 &&
        path[4] === 'otp' &&
        isUuid(path[5]) &&
        path[6] === 'delivery' &&
        request.method === 'GET' &&
        !request.nextUrl.search)
    )
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const organizationInvitations =
    path[1] === 'organizations' && isUuid(path[2]) && path[3] === 'invitations';
  const myInvitations =
    path[1] === 'me' && path[2] === 'organization-invitations';
  const validInvitationCursor =
    !request.nextUrl.search ||
    (Array.from(request.nextUrl.searchParams.keys()).length === 1 &&
      isUuid(request.nextUrl.searchParams.get('before') ?? undefined));
  const invitationRoute =
    (organizationInvitations || myInvitations) &&
    ((request.method === 'GET' &&
      path.length === (myInvitations ? 3 : 4) &&
      validInvitationCursor) ||
      (request.method === 'POST' &&
        !request.nextUrl.search &&
        ((organizationInvitations &&
          (path.length === 4 ||
            (path.length === 6 && isUuid(path[4]) && path[5] === 'revoke'))) ||
          (myInvitations &&
            path.length === 5 &&
            isUuid(path[3]) &&
            ['accept', 'decline'].includes(path[4] ?? '')))));
  const emailInvitationRoute =
    !request.nextUrl.search &&
    ((path[1] === 'organizations' &&
      isUuid(path[2]) &&
      path[3] === 'email-invitations' &&
      ((path.length === 4 && ['GET', 'POST'].includes(request.method)) ||
        (path.length === 6 &&
          isUuid(path[4]) &&
          path[5] === 'revoke' &&
          request.method === 'POST'))) ||
      (path[1] === 'me' &&
        path[2] === 'organization-email-invitations' &&
        path.length === 4 &&
        ['preview', 'accept'].includes(path[3] ?? '') &&
        request.method === 'POST'));
  const emailInvitationAuth =
    path[1] === 'auth' && path[2] === 'organization-email-invitations';
  const publicEmailInvitationRoute =
    emailInvitationAuth &&
    path.length === 4 &&
    ['validate', 'register'].includes(path[3] ?? '') &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const ownOrganizationsRoute =
    path[1] === 'organizations' &&
    ((path.length === 2 && ['GET', 'POST'].includes(request.method)) ||
      (path.length === 4 &&
        isUuid(path[2]) &&
        ((path[3] === 'members' && ['GET', 'PATCH'].includes(request.method)) ||
          (path[3] === 'workspace' &&
            request.method === 'GET' &&
            !request.nextUrl.search) ||
          (path[3] === 'activity' && request.method === 'GET'))));
  const personalFeeds = path[1] === 'account' && path[2] === 'feeds';
  const formDrafts = path[1] === 'account' && path[2] === 'listing-drafts';
  const formDraftItem = formDrafts && path.length === 4 && isUuid(path[3]);
  const listingContacts =
    path[1] === 'listings' && path[3] === 'contact-settings';
  const listingContactsRoute =
    listingContacts &&
    path.length === 4 &&
    isUuid(path[2]) &&
    ['GET', 'PUT'].includes(request.method);
  const accountContacts =
    path[1] === 'account' &&
    ['contact-settings', 'contact-phones'].includes(path[2] ?? '');
  const accountContactsRoute =
    path[2] === 'contact-settings'
      ? path.length === 3 && ['GET', 'PATCH'].includes(request.method)
      : (path.length === 3 && request.method === 'POST') ||
        (path.length === 4 &&
          ((request.method === 'POST' &&
            ['request', 'verify'].includes(path[3] ?? '')) ||
            (request.method === 'DELETE' && isUuid(path[3]))));
  const organizationFeeds =
    path[1] === 'organizations' && isUuid(path[2]) && path[3] === 'feeds';
  const tail = path.slice(personalFeeds ? 3 : 4);
  const feedRun = isUuid(tail[0]) && tail[1] === 'runs' && isUuid(tail[2]);
  const personalDraftRoute =
    personalFeeds &&
    !request.nextUrl.search &&
    tail[0] === 'drafts' &&
    ((tail.length === 1 && ['GET', 'PUT'].includes(request.method)) ||
      (tail.length === 3 &&
        request.method === 'DELETE' &&
        ['cian', 'avito', 'yandex', 'domclick'].includes(tail[1] ?? '') &&
        isUuid(tail[2])));
  const ownFeedsRoute =
    (personalFeeds || organizationFeeds) &&
    ((tail.length === 1 && tail[0] === 'link' && request.method === 'POST') ||
      (request.method === 'GET' &&
        ((tail.length === 1 && tail[0] === 'links') ||
          (feedRun &&
            (tail.length === 3 ||
              (tail.length === 4 &&
                ['items', 'comparison'].includes(tail[3] ?? '')))))));
  const developerProjectsRoute =
    path[1] === 'structures' &&
    !request.nextUrl.search &&
    ((path.length === 3 &&
      ((request.method === 'GET' && isUuid(path[2])) ||
        (request.method === 'POST' &&
          ['complexes', 'buildings', 'sections', 'floors'].includes(
            path[2] ?? '',
          )))) ||
      (request.method === 'PATCH' &&
        path.length === 4 &&
        path[2] === 'buildings' &&
        isUuid(path[3])));
  const propertyRoute =
    path[1] === 'properties' &&
    ((path.length === 2 && request.method === 'POST') ||
      (path.length === 3 &&
        isUuid(path[2]) &&
        ['GET', 'PATCH'].includes(request.method)));
  const moderationRoute =
    path[1] === 'admin' &&
    path[2] === 'moderation' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        ((path[4] === 'materials' && request.method === 'GET') ||
          (path[4] === 'decision' && request.method === 'POST'))) ||
      (path.length === 7 &&
        isUuid(path[3]) &&
        path[4] === 'media' &&
        isUuid(path[5]) &&
        ['thumb', 'small', 'large', 'avif'].includes(path[6] ?? '') &&
        request.method === 'GET'));
  const adminPasswordResetRoute =
    path[0] === 'v1' &&
    path[1] === 'admin' &&
    path[2] === 'users' &&
    path.length === 5 &&
    isUuid(path[3]) &&
    path[4] === 'password-reset' &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const staffPermissionsRoute =
    path[1] === 'admin' &&
    path[2] === 'users' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 5 &&
        path[4] === 'permissions' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          path[3] ?? '',
        ) &&
        ['GET', 'PATCH'].includes(request.method)));
  const staffSnapshot =
    path[1] === 'admin' &&
    ['operations', 'overview'].includes(path[2] ?? '') &&
    path.length === 3 &&
    request.method === 'GET' &&
    !request.nextUrl.search;
  const registrationRoute =
    path[1] === 'admin' &&
    path[2] === 'registration-approvals' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 4 && isUuid(path[3]) && request.method === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        request.method === 'POST'));
  const feedTrustRoute =
    path[1] === 'admin' &&
    path[2] === 'integrations' &&
    path[3] === 'feeds' &&
    ((path.length === 4 && request.method === 'GET') ||
      (path.length === 6 &&
        isUuid(path[4]) &&
        path[5] === 'trust' &&
        request.method === 'PATCH'));
  const launchInterest =
    path[1] === 'launch-interest' &&
    path.length === 2 &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const publicSupport =
    path[1] === 'support' &&
    path[2] === 'tickets' &&
    (path.length === 3 || (path.length === 4 && path[3] === 'status')) &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const supportQueue =
    path[1] === 'admin' &&
    path[2] === 'support' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 4 &&
        isUuid(path[3]) &&
        request.method === 'GET' &&
        !request.nextUrl.search) ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'reply' &&
        request.method === 'POST' &&
        !request.nextUrl.search));
  const messageReportsRoute =
    path[1] === 'admin' &&
    path[2] === 'message-reports' &&
    ((path.length === 3 && request.method === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        request.method === 'POST' &&
        !request.nextUrl.search));
  const feedback =
    ['account', 'admin'].includes(path[1] ?? '') && path[2] === 'feedback';
  const feedbackRoute =
    feedback &&
    path.length === 3 &&
    request.method === (path[1] === 'admin' ? 'GET' : 'POST');
  const adminDirectoryRoute =
    path[1] === 'admin' &&
    path[2] === 'search' &&
    path.length === 4 &&
    ['users', 'listings'].includes(path[3] ?? '') &&
    request.method === 'POST' &&
    !request.nextUrl.search;
  const adminAuditRoute =
    path.length === 3 &&
    path[1] === 'admin' &&
    path[2] === 'audit' &&
    request.method === 'GET' &&
    validAuditQuery(request.nextUrl.searchParams);
  const profilePictures =
    path[1] === 'search' &&
    ['professional-profile', 'professionals'].includes(path[2] ?? '') &&
    path.includes('image', 3);
  const listingMedia = path[1] === 'media' && path[2] === 'listing';
  const photoMutation =
    listingMedia && ['photo-order', 'photo', 'file'].includes(path[4] ?? '');
  const photoMutationRoute =
    photoMutation &&
    isUuid(path[3]) &&
    request.method === 'PUT' &&
    !request.nextUrl.search &&
    ((path[4] === 'photo-order' && path.length === 5) ||
      (path.length === 7 &&
        isUuid(path[5]) &&
        ((path[4] === 'photo' && path[6] === 'rotation') ||
          (path[4] === 'file' && path[6] === 'kind'))));
  const myProfile = path[2] === 'professional-profile';
  const assetIndex = myProfile && path[3] === 'agency' ? 5 : myProfile ? 3 : 4;
  const validProfile = myProfile
    ? assetIndex === 3 || isUuid(path[4])
    : isUuid(path[3]);
  const uploadPicture =
    profilePictures &&
    validProfile &&
    myProfile &&
    path[assetIndex] === 'image' &&
    path.length === assetIndex + 1 &&
    request.method === 'PUT';
  const versionedPicture =
    validProfile &&
    path[assetIndex] === 'image' &&
    path.length === assetIndex + 2 &&
    isUuid(path[assetIndex + 1]) &&
    (request.method === 'GET' || (myProfile && request.method === 'DELETE'));
  const profileCertificates =
    path[1] === 'search' &&
    (myProfile || path[2] === 'professionals') &&
    path.includes('certificates', 3);
  const certificatePath =
    profileCertificates &&
    validProfile &&
    path[assetIndex] === 'certificates' &&
    !request.nextUrl.search;
  const uploadCertificate =
    certificatePath &&
    myProfile &&
    path.length === assetIndex + 1 &&
    request.method === 'POST';
  const certificateFile =
    certificatePath &&
    path.length === assetIndex + 2 &&
    isUuid(path[assetIndex + 1]);
  const readCertificate = certificateFile && request.method === 'GET';
  const editCertificate =
    certificateFile &&
    myProfile &&
    ['PATCH', 'DELETE'].includes(request.method);
  const socialAuth = path[1] === 'auth' && path[2] === 'social';
  const socialRoute =
    socialAuth &&
    !request.nextUrl.search &&
    ((request.method === 'GET' &&
      path.length === 4 &&
      ['capabilities', 'profile', 'profile-avatar'].includes(path[3] ?? '')) ||
      (request.method === 'POST' &&
        ((path.length === 4 && path[3] === 'register') ||
          (path.length === 5 && path[3] === 'profile' && path[4] === 'link'))));
  if (
    path[0] !== 'v1' ||
    (emailInvitationAuth && !publicEmailInvitationRoute) ||
    (socialAuth && !socialRoute) ||
    (request.method === 'PUT' &&
      !prismAdmin &&
      !formDraftItem &&
      !personalDraftRoute &&
      !listingContactsRoute &&
      !photoMutationRoute &&
      !uploadPicture) ||
    (photoMutation && !photoMutationRoute) ||
    (profilePictures && !uploadPicture && !versionedPicture) ||
    (profileCertificates &&
      !uploadCertificate &&
      !readCertificate &&
      !editCertificate) ||
    (listingContacts && !listingContactsRoute) ||
    (accountContacts && !accountContactsRoute) ||
    (formDrafts &&
      !(
        (request.method === 'GET' &&
          (path.length === 3 || (path.length === 4 && path[3] === 'page'))) ||
        (formDraftItem && ['GET', 'PUT', 'DELETE'].includes(request.method))
      )) ||
    (personalFeeds && !ownFeedsRoute && !personalDraftRoute) ||
    (feedback && !feedbackRoute) ||
    (!prismPublic &&
      !prismAdmin &&
      !publicListingEvent &&
      !authenticatedListingEvent &&
      !firstVisit &&
      !publicApartmentPrices &&
      !listingAnalyticsRoute &&
      !reviewQueue &&
      !reviewAppealRoute &&
      !adminDirectoryRoute &&
      !adminAuditRoute &&
      !launchInterest &&
      !publicSupport &&
      !supportQueue &&
      !messageReportsRoute &&
      !feedbackRoute &&
      !feedTrustRoute &&
      !staffPermissionsRoute &&
      !adminPasswordResetRoute &&
      !staffSnapshot &&
      !registrationRoute &&
      !developerProjectsRoute &&
      !propertyRoute &&
      !invitationRoute &&
      !emailInvitationRoute &&
      !ownOrganizationsRoute &&
      !ownFeedsRoute &&
      !moderationRoute &&
      ![
        'auth',
        'search',
        'listings',
        'account',
        'media',
        'geo',
        'regions',
        'catalog',
        'categories',
      ].includes(path[1] ?? '')) ||
    path.some((s) => !/^[a-zA-Z0-9_-]+$/.test(s))
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const mutation = !['GET', 'HEAD'].includes(request.method);
  const csrfRecovery = endpoint === 'v1/auth/csrf';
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
  if (
    isBrowserSessionProbe(endpoint, request.method) &&
    request.headers.get(guestSessionProbeHeader) === '1' &&
    !request.cookies.has('raui_session')
  )
    return new NextResponse(null, {
      status: 204,
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie, ' + guestSessionProbeHeader,
      },
    });
  const headers = new Headers();
  const signedSupportSubmission =
    publicSupport && path.length === 3 && request.headers.has('x-csrf-token');
  const forwardedHeaders =
    launchInterest ||
    publicEmailInvitationRoute ||
    (publicSupport && !signedSupportSubmission) ||
    prismPublic ||
    publicListingEvent ||
    firstVisit ||
    publicApartmentPrices
      ? ['content-type']
      : ['cookie', 'content-type', 'x-csrf-token', 'idempotency-key'];
  for (const key of forwardedHeaders) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (request.method === 'POST' && sessionCreation.has(endpoint)) {
    const agent = request.headers.get('user-agent');
    if (agent) headers.set('user-agent', agent.slice(0, 512));
  }
  if (mutation)
    headers.set(
      'origin',
      process.env.WEB_ORIGIN ?? new URL(request.url).origin,
    );
  try {
    const target = '/' + path.join('/') + request.nextUrl.search;
    // The API bounds streamed bodies before decoding them.
    const body =
      (uploadPicture ||
        uploadCertificate ||
        launchInterest ||
        publicSupport ||
        reviewAppealRoute ||
        publicListingEvent ||
        prismPublic ||
        authenticatedListingEvent ||
        firstVisit ||
        publicApartmentPrices) &&
      request.body
        ? { body: request.body, duplex: 'half' as const }
        : mutation
          ? { body: await request.arrayBuffer() }
          : {};
    const response = await backendFetch(target, request.headers, {
      method: request.method,
      headers,
      ...body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const retryAfter =
      response.status === 429 ? response.headers.get('Retry-After') : null;
    if (adminAuditRoute) {
      return NextResponse.json(
        response.ok
          ? browserAuditEvents(await response.json())
          : { message: 'Журнал действий недоступен.' },
        {
          status: response.status,
          headers: {
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            ...(retryAfter && { 'Retry-After': retryAfter }),
          },
        },
      );
    }
    const responseType = response.headers.get('Content-Type');
    const certificateType =
      readCertificate && response.ok
        ? responseType?.split(';', 1)[0]?.toLowerCase().trim()
        : undefined;
    if (
      readCertificate &&
      response.ok &&
      certificateType !== 'image/webp' &&
      certificateType !== 'application/pdf'
    ) {
      await response.body?.cancel();
      return NextResponse.json(
        { message: 'Не удалось прочитать сертификат.' },
        {
          status: 502,
          headers: {
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }
    const output = new NextResponse(response.body, {
      status: response.status,
      headers: {
        'Content-Type': certificateType ?? responseType ?? 'application/json',
        'Cache-Control':
          securityRoutes.has(endpoint) ||
          listingAnalyticsRoute ||
          reviewAppealRoute ||
          profileCertificates
            ? 'private, no-store'
            : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(retryAfter && { 'Retry-After': retryAfter }),
        ...(certificateType === 'application/pdf' && {
          'Content-Disposition': 'attachment; filename="certificate.pdf"',
          'Content-Security-Policy': 'sandbox',
        }),
      },
    });
    if (!prismPublic)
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
  POST = proxy,
  PUT = proxy,
  PATCH = proxy,
  DELETE = proxy;
