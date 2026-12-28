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

const isUuid = (value: string | undefined) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value ?? '',
  );

function allowsAccount(path: string[], method: string) {
  const [, , resource, value, action] = path;
  const readOrCreate = method === 'GET' || method === 'POST';
  switch (resource) {
    case 'clients':
      return (
        (path.length === 3 && method === 'GET') ||
        (path.length === 4 &&
          ((value === 'listings' && method === 'GET') ||
            (value === 'work' && readOrCreate))) ||
        (path.length === 5 &&
          value === 'work' &&
          isUuid(action) &&
          method === 'PATCH')
      );
    case 'early-participant':
      return path.length === 3 && readOrCreate;
    case 'inquiry-preferences':
      return path.length === 3 && (method === 'GET' || method === 'PATCH');
    case 'listing-notes':
      return (
        path.length === 4 &&
        isUuid(value) &&
        (method === 'GET' || method === 'PATCH')
      );
    case 'professional-reviews':
      return (
        isUuid(value) &&
        ((path.length === 4 && method === 'GET') ||
          (isUuid(action) &&
            ((path.length === 5 && method === 'GET') ||
              (path.length === 6 &&
                ((path[5] === 'reply' && method === 'PATCH') ||
                  (path[5] === 'appeal' && method === 'POST'))))))
      );
    case 'promotion-credits':
      return (
        (path.length === 3 && method === 'GET') ||
        (path.length === 4 && value === 'activate' && method === 'POST')
      );
    case 'listing-marks':
    case 'listing-quality':
    case 'wallet':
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
        (path.length === 5 &&
          isUuid(value) &&
          action === 'subscription' &&
          readOrCreate) ||
        (path.length === 3 && readOrCreate) ||
        (path.length === 4 &&
          isUuid(value) &&
          (method === 'PATCH' || method === 'DELETE'))
      );
    case 'inquiries':
      return path.length === 4 && isUuid(value) && method === 'POST';
    case 'threads':
      return (
        (path.length === 7 &&
          isUuid(value) &&
          action === 'messages' &&
          /^[1-9][0-9]{0,18}$/.test(path[5] ?? '') &&
          BigInt(path[5]!) <= 9223372036854775807n &&
          path[6] === 'report' &&
          method === 'POST') ||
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
        (path.length === 4 && isUuid(value) && method === 'GET') ||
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
  // Route permissions match GET. The upstream request retains the original method.
  const routeMethod = request.method === 'HEAD' ? 'GET' : request.method;
  const endpoint = path.join('/');
  if (
    (securityRoutes.has(path.slice(0, 3).join('/')) ||
      securityRoutes.has(path.slice(0, 5).join('/'))) &&
    (request.nextUrl.search || securityRoutes.get(endpoint) !== routeMethod)
  )
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const publicListingEvent =
    routeMethod === 'POST' && endpoint === 'v1/analytics/public-events';
  const authenticatedListingEvent =
    routeMethod === 'POST' &&
    endpoint === 'v1/analytics/events' &&
    !request.nextUrl.search;
  const listingAnalyticsRoute =
    path.length === 4 &&
    path[1] === 'analytics' &&
    path[2] === 'listings' &&
    isUuid(path[3]) &&
    routeMethod === 'GET' &&
    !request.nextUrl.search;
  // Public search reads must stay anonymous even when a browser supplies a
  // same-origin session cookie. The usual origin check below still applies.
  const publicSearch =
    routeMethod === 'POST' &&
    ['v1/search', 'v1/search/map', 'v1/search/selection'].includes(endpoint);
  const publicApartmentPrices =
    routeMethod === 'POST' &&
    path.join('/') === 'v1/analytics/apartment-prices';
  const firstVisit =
    path.join('/') === 'v1/analytics/first-visit' &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
  const reviewQueue =
    path[1] === 'admin' &&
    path[2] === 'professional-reviews' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        routeMethod === 'POST'));
  const reviewAppeals =
    path[1] === 'admin' && path[2] === 'professional-review-appeals';
  const validAppealPage =
    !request.nextUrl.search ||
    (request.nextUrl.searchParams.size === 1 &&
      /^[1-9][0-9]{0,8}$/.test(request.nextUrl.searchParams.get('page') ?? ''));
  const reviewAppealRoute =
    reviewAppeals &&
    ((path.length === 3 && routeMethod === 'GET' && validAppealPage) ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        routeMethod === 'POST' &&
        !request.nextUrl.search));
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
        routeMethod === 'POST') ||
      (path.length === 7 &&
        path[4] === 'otp' &&
        isUuid(path[5]) &&
        path[6] === 'delivery' &&
        routeMethod === 'GET' &&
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
    ((routeMethod === 'GET' &&
      path.length === (myInvitations ? 3 : 4) &&
      validInvitationCursor) ||
      (routeMethod === 'POST' &&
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
      ((path.length === 4 && ['GET', 'POST'].includes(routeMethod)) ||
        (path.length === 6 &&
          isUuid(path[4]) &&
          path[5] === 'revoke' &&
          routeMethod === 'POST'))) ||
      (path[1] === 'me' &&
        path[2] === 'organization-email-invitations' &&
        path.length === 4 &&
        ['preview', 'accept'].includes(path[3] ?? '') &&
        routeMethod === 'POST'));
  const emailInvitationAuth =
    path[1] === 'auth' && path[2] === 'organization-email-invitations';
  const publicEmailInvitationRoute =
    emailInvitationAuth &&
    path.length === 4 &&
    ['validate', 'register'].includes(path[3] ?? '') &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
  const ownOrganizationsRoute =
    path[1] === 'organizations' &&
    ((path.length === 2 && ['GET', 'POST'].includes(routeMethod)) ||
      (path.length === 4 &&
        isUuid(path[2]) &&
        ((path[3] === 'members' && ['GET', 'PATCH'].includes(routeMethod)) ||
          (path[3] === 'workspace' &&
            routeMethod === 'GET' &&
            !request.nextUrl.search) ||
          (path[3] === 'activity' && routeMethod === 'GET'))));
  const personalFeeds = path[1] === 'account' && path[2] === 'feeds';
  const formDrafts = path[1] === 'account' && path[2] === 'listing-drafts';
  const formDraftItem = formDrafts && path.length === 4 && isUuid(path[3]);
  const listingContacts =
    path[1] === 'listings' && path[3] === 'contact-settings';
  const listingContactsRoute =
    listingContacts &&
    path.length === 4 &&
    isUuid(path[2]) &&
    ['GET', 'PUT'].includes(routeMethod);
  const accountContacts =
    path[1] === 'account' &&
    ['contact-settings', 'contact-phones'].includes(path[2] ?? '');
  const accountContactsRoute =
    path[2] === 'contact-settings'
      ? path.length === 3 && ['GET', 'PATCH'].includes(routeMethod)
      : (path.length === 3 && routeMethod === 'POST') ||
        (path.length === 4 &&
          ((routeMethod === 'POST' &&
            ['request', 'verify'].includes(path[3] ?? '')) ||
            (routeMethod === 'DELETE' && isUuid(path[3]))));
  const organizationFeeds =
    path[1] === 'organizations' && isUuid(path[2]) && path[3] === 'feeds';
  const tail = path.slice(personalFeeds ? 3 : 4);
  const feedRun = isUuid(tail[0]) && tail[1] === 'runs' && isUuid(tail[2]);
  const personalDraftRoute =
    personalFeeds &&
    !request.nextUrl.search &&
    tail[0] === 'drafts' &&
    ((tail.length === 1 && ['GET', 'PUT'].includes(routeMethod)) ||
      (tail.length === 3 &&
        routeMethod === 'DELETE' &&
        ['cian', 'avito', 'yandex', 'domclick'].includes(tail[1] ?? '') &&
        isUuid(tail[2])));
  const ownFeedsRoute =
    (personalFeeds || organizationFeeds) &&
    ((tail.length === 1 && tail[0] === 'link' && routeMethod === 'POST') ||
      (routeMethod === 'GET' &&
        ((tail.length === 1 && tail[0] === 'links') ||
          (feedRun &&
            (tail.length === 3 ||
              (tail.length === 4 &&
                ['items', 'comparison'].includes(tail[3] ?? '')))))));
  const developerProjectsRoute =
    path[1] === 'structures' &&
    !request.nextUrl.search &&
    ((path.length === 3 &&
      ((routeMethod === 'GET' && isUuid(path[2])) ||
        (routeMethod === 'POST' &&
          ['complexes', 'buildings', 'sections', 'floors'].includes(
            path[2] ?? '',
          )))) ||
      (routeMethod === 'PATCH' &&
        path.length === 4 &&
        path[2] === 'buildings' &&
        isUuid(path[3])));
  const propertyRoute =
    path[1] === 'properties' &&
    ((path.length === 2 && routeMethod === 'POST') ||
      (path.length === 3 &&
        isUuid(path[2]) &&
        ['GET', 'PATCH'].includes(routeMethod)));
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
  const adminPasswordResetRoute =
    path[0] === 'v1' &&
    path[1] === 'admin' &&
    path[2] === 'users' &&
    path.length === 5 &&
    isUuid(path[3]) &&
    path[4] === 'password-reset' &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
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
  const staffSnapshot =
    path[1] === 'admin' &&
    ['operations', 'overview'].includes(path[2] ?? '') &&
    path.length === 3 &&
    routeMethod === 'GET' &&
    !request.nextUrl.search;
  const registrationRoute =
    path[1] === 'admin' &&
    path[2] === 'registration-approvals' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 4 && isUuid(path[3]) && routeMethod === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        routeMethod === 'POST'));
  const feedTrustRoute =
    path[1] === 'admin' &&
    path[2] === 'integrations' &&
    path[3] === 'feeds' &&
    ((path.length === 4 && routeMethod === 'GET') ||
      (path.length === 6 &&
        isUuid(path[4]) &&
        path[5] === 'trust' &&
        routeMethod === 'PATCH'));
  const launchInterest =
    path[1] === 'launch-interest' &&
    path.length === 2 &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
  const publicSupport =
    path[1] === 'support' &&
    path[2] === 'tickets' &&
    (path.length === 3 || (path.length === 4 && path[3] === 'status')) &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
  const supportQueue =
    path[1] === 'admin' &&
    path[2] === 'support' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 4 &&
        isUuid(path[3]) &&
        routeMethod === 'GET' &&
        !request.nextUrl.search) ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'reply' &&
        routeMethod === 'POST' &&
        !request.nextUrl.search));
  const messageReportsRoute =
    path[1] === 'admin' &&
    path[2] === 'message-reports' &&
    ((path.length === 3 && routeMethod === 'GET') ||
      (path.length === 5 &&
        isUuid(path[3]) &&
        path[4] === 'decision' &&
        routeMethod === 'POST' &&
        !request.nextUrl.search));
  const feedback =
    ['account', 'admin'].includes(path[1] ?? '') && path[2] === 'feedback';
  const feedbackRoute =
    feedback &&
    path.length === 3 &&
    routeMethod === (path[1] === 'admin' ? 'GET' : 'POST');
  const adminDirectoryRoute =
    path[1] === 'admin' &&
    path[2] === 'search' &&
    path.length === 4 &&
    ['users', 'listings'].includes(path[3] ?? '') &&
    routeMethod === 'POST' &&
    !request.nextUrl.search;
  const adminAuditRoute =
    path.length === 3 &&
    path[1] === 'admin' &&
    path[2] === 'audit' &&
    routeMethod === 'GET' &&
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
    routeMethod === 'PUT' &&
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
    routeMethod === 'PUT';
  const versionedPicture =
    validProfile &&
    path[assetIndex] === 'image' &&
    path.length === assetIndex + 2 &&
    isUuid(path[assetIndex + 1]) &&
    (routeMethod === 'GET' || (myProfile && routeMethod === 'DELETE'));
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
    routeMethod === 'POST';
  const certificateFile =
    certificatePath &&
    path.length === assetIndex + 2 &&
    isUuid(path[assetIndex + 1]);
  const readCertificate = certificateFile && routeMethod === 'GET';
  const editCertificate =
    certificateFile && myProfile && ['PATCH', 'DELETE'].includes(routeMethod);
  const regionsRoute =
    path[1] === 'regions' &&
    routeMethod === 'GET' &&
    (path.length === 2 ||
      (path.length === 4 &&
        /^[a-z][a-z0-9_]{0,49}$/.test(path[2] ?? '') &&
        path[3] === 'filters'));
  const accountRoute =
    path[1] === 'account' &&
    (formDrafts ||
      accountContacts ||
      personalFeeds ||
      feedback ||
      allowsAccount(path, routeMethod));
  const searchRoute =
    path[1] === 'search' &&
    (profilePictures ||
      profileCertificates ||
      (routeMethod === 'POST' &&
        (path.length === 2 ||
          (path.length === 3 &&
            ['selection', 'map'].includes(path[2] ?? '')))) ||
      (routeMethod === 'GET' &&
        ((path.length === 3 &&
          [
            'sitemap',
            'region-counts',
            'recent',
            'locations',
            'projects',
            'countryside',
            'professional-agency-options',
            'professionals',
          ].includes(path[2] ?? '')) ||
          (path.length === 4 &&
            ((path[2] === 'sitemap' && path[3] === 'partitions') ||
              (path[2] === 'countryside' && path[3] === 'inventory'))))) ||
      (path[2] === 'professionals' &&
        isUuid(path[3]) &&
        ((routeMethod === 'GET' &&
          (path.length === 4 || (path.length === 5 && path[4] === 'team'))) ||
          (path.length === 5 &&
            path[4] === 'reviews' &&
            ['GET', 'POST'].includes(routeMethod)))) ||
      (myProfile &&
        validProfile &&
        ((path.length === assetIndex &&
          ['GET', 'PATCH'].includes(routeMethod)) ||
          (path.length === assetIndex + 1 &&
            path[assetIndex] === 'publication' &&
            routeMethod === 'PATCH'))));
  const socialAuth = path[1] === 'auth' && path[2] === 'social';
  const socialRoute =
    socialAuth &&
    !request.nextUrl.search &&
    ((routeMethod === 'GET' &&
      path.length === 4 &&
      ['capabilities', 'profile', 'profile-avatar'].includes(path[3] ?? '')) ||
      (routeMethod === 'POST' &&
        ((path.length === 4 && path[3] === 'register') ||
          (path.length === 5 && path[3] === 'profile' && path[4] === 'link'))));
  if (
    path[0] !== 'v1' ||
    (emailInvitationAuth && !publicEmailInvitationRoute) ||
    (socialAuth && !socialRoute) ||
    (routeMethod === 'PUT' &&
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
        (routeMethod === 'GET' &&
          (path.length === 3 || (path.length === 4 && path[3] === 'page'))) ||
        (formDraftItem && ['GET', 'PUT', 'DELETE'].includes(routeMethod))
      )) ||
    (personalFeeds && !ownFeedsRoute && !personalDraftRoute) ||
    (feedback && !feedbackRoute) ||
    (!publicListingEvent &&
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
      !accountRoute &&
      !regionsRoute &&
      !searchRoute &&
      !invitationRoute &&
      !emailInvitationRoute &&
      !ownOrganizationsRoute &&
      !ownFeedsRoute &&
      !moderationRoute &&
      !['auth', 'listings', 'media', 'geo', 'catalog', 'categories'].includes(
        path[1] ?? '',
      )) ||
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
    isBrowserSessionProbe(endpoint, routeMethod) &&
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
    publicListingEvent ||
    firstVisit ||
    publicSearch ||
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
      ((request.method === 'POST' &&
        endpoint === 'v1/media' &&
        headers.get('content-type') === 'application/octet-stream') ||
        uploadPicture ||
        uploadCertificate ||
        launchInterest ||
        publicSupport ||
        reviewAppealRoute ||
        publicListingEvent ||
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
    if (adminAuditRoute && request.method !== 'HEAD') {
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
export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const response = await proxy(request, context);
  await response.body?.cancel();
  return new NextResponse(null, {
    status: response.status,
    headers: response.headers,
  });
}
export const GET = proxy,
  POST = proxy,
  PUT = proxy,
  PATCH = proxy,
  DELETE = proxy;
