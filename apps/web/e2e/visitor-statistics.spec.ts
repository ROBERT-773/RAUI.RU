import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { portalCounter, portalOrigin, metrikaOrigin } from '../lib/metrika';
import { continueWithIdentifier } from './sign-in';

// Start a local production-configured web build with SITE_URL=https://raui.ru.
// All browser requests are intercepted. Only the loopback server is contacted.
test.skip(
  process.env.E2E_METRIKA_LOCAL !== 'true',
  'requires a production-configured loopback web server',
);
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ context, baseURL }) => {
  const loopback = new URL(baseURL!);
  expect(['127.0.0.1', 'localhost']).toContain(loopback.hostname);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== portalOrigin) return route.abort();
    if (url.pathname === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrfToken: 'private-csrf' } });
    if (url.pathname === '/api/v1/account/threads')
      return route.fulfill({
        json: {
          items: [
            {
              id: 'private-thread',
              listing_id: 'private-listing',
              listing_title: 'private-listing-title',
            },
          ],
          cursor: null,
        },
      });
    if (url.pathname.endsWith('/private-thread/messages'))
      return route.fulfill({
        json: {
          items: [
            {
              id: 'private-id',
              body: 'private incoming text',
              created_at: '2026-11-01T12:00:00Z',
            },
          ],
          cursor: null,
        },
      });
    if (url.pathname.startsWith('/api/')) {
      const json =
        url.pathname === '/api/v1/auth/me'
          ? {
              id: 'private-id',
              role: 'buyer',
              display_name: 'Private Name',
              documentsAccepted: true,
            }
          : { items: [], cursor: null };
      return route.fulfill({ json });
    }
    const target = new URL(loopback.origin);
    target.pathname = url.pathname;
    target.search = url.search;
    const response = await route.fetch({
      url: target.href,
      maxRedirects: 0,
      maxRetries: 2,
    });
    return route.fulfill({ response });
  });
});

test('consent, retry, SPA sections and revocation use only sanitized data', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    if (window === window.top)
      localStorage.setItem('raui_google_statistics_v1', 'no');
  });
  let attempts = 0,
    frames = 0;
  const packets: unknown[][] = [];
  const referrers: (string | undefined)[] = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === metrikaOrigin) {
      referrers.push(request.headers().referer);
      if (url.pathname === '/metrika/tag.js') {
        attempts++;
        if (attempts === 1) return route.abort();
        return route.fulfill({
          contentType: 'application/javascript',
          body: `
          let canReadParent;
          try { canReadParent = Boolean(parent.document.body); }
          catch { canReadParent = false; }
          window.ym = (...args) => fetch('https://mc.yandex.ru/watch/test', {
            method: 'POST', mode: 'no-cors', body: JSON.stringify([
              ...args, {canReadParent, referrer: document.referrer, url: location.href,
              inputs: document.querySelectorAll('input, textarea, a').length}
            ])
          });
        `,
        });
      }
      if (url.pathname === '/watch/test') {
        packets.push(JSON.parse(request.postData()!));
        return route.fulfill({ status: 204 });
      }
      return route.abort();
    }
    if (url.pathname === '/visitor-statistics/frame') {
      frames++;
      expect(request.headers().referer).toBeUndefined();
    }
    return route.fallback();
  });
  await page.goto(
    portalOrigin +
      '/services?utm_source=yandex&utm_medium=cpc&utm_campaign=private-mail&secret=private-token#private-hash',
    { referer: 'https://yandex.ru/search?text=private-query' },
  );
  await page.getByRole('button', { name: 'Отказаться' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Настройки статистики' }).click();
  expect([frames, attempts]).toEqual([0, 0]);
  await page.getByRole('button', { name: 'Разрешить' }).click();
  await expect.poll(() => packets.map((x) => x[1])).toContain('hit');
  expect(attempts).toBe(2);
  expect(packets[0]).toMatchObject([
    portalCounter,
    'init',
    {
      defer: true,
      clickmap: false,
      trackLinks: false,
      webvisor: false,
      sendTitle: false,
    },
    { canReadParent: false, referrer: '', inputs: 0 },
  ]);
  expect(packets[1]?.[2]).toBe(
    portalOrigin + '/services?utm_source=yandex&utm_medium=cpc',
  );
  expect(packets[1]?.[3]).toMatchObject({ referer: 'https://yandex.ru/' });
  await page.goto(portalOrigin + '/account?tab=messages');
  await expect
    .poll(() => packets.map((x) => x[2]))
    .toContain(portalOrigin + '/account/messages');
  await page.evaluate(() => {
    history.replaceState(
      null,
      '',
      '/account?tab=messages&thread=private-thread#private-message',
    );
    window.dispatchEvent(
      new CustomEvent('raui-statistics-goal', { detail: 'private-message' }),
    );
  });
  await page.getByRole('button', { name: 'Открыть переписку' }).click();
  await expect(
    page.getByText('private incoming text', { exact: false }),
  ).toBeVisible();
  await page
    .getByLabel('Ответ')
    .fill('private outgoing text guest@example.test');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => packets.map((x) => x[2])).toContain('message_sent');
  expect(packets.filter((x) => x[1] === 'reachGoal').map((x) => x[2])).toEqual([
    'message_sent',
  ]);
  expect(
    packets.filter((x) => x[2] === portalOrigin + '/account/messages'),
  ).toHaveLength(1);
  // WebKit may include the public origin on fetches from the isolated frame.
  expect(
    referrers.every((value) => !value || value === portalOrigin + '/'),
  ).toBe(true);
  expect(JSON.stringify(packets)).not.toMatch(
    /private[- ]|Private Name|secret=|thread=|guest@example/,
  );
  await page.getByRole('button', { name: 'Настройки статистики' }).click();
  await page.getByRole('button', { name: 'Отказаться' }).click();
  await expect(
    page.locator('iframe[title="Статистика посещений"]'),
  ).toHaveCount(0);
  const count = packets.length;
  await page.goto(portalOrigin + '/account?tab=favorite');
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Настройки статистики' }),
  ).toBeVisible();
  expect([frames, packets.length]).toEqual([2, count]);
});

test('Google analytics starts only with its own consent and tracks public sections only', async ({
  context,
  page,
}) => {
  const measurementId = process.env.GA4_MEASUREMENT_ID;
  test.skip(
    !measurementId,
    'requires a loopback web server with a test GA4 ID',
  );

  await context.addInitScript(() => {
    if (window === window.top)
      localStorage.setItem('raui_visitor_statistics_v3', 'yes');
  });
  const commands: unknown[][] = [];
  let googleRequests = 0;
  let tagAttempts = 0;
  await context.route(
    'https://www.googletagmanager.com/gtag/js?**',
    (route) => {
      googleRequests++;
      tagAttempts++;
      expect(new URL(route.request().url()).searchParams.get('id')).toBe(
        measurementId,
      );
      expect(route.request().headers().referer).toBeUndefined();
      if (tagAttempts === 1) return route.abort();
      return route.fulfill({
        contentType: 'application/javascript',
        body: `
        function collect(command) {
          let canReadParent;
          try { canReadParent = Boolean(parent.document.body); }
          catch { canReadParent = false; }
          fetch('https://www.google-analytics.com/g/collect', {
            method: 'POST', mode: 'no-cors',
            body: JSON.stringify([...command, { canReadParent, referrer: document.referrer }])
          });
        }
        dataLayer.forEach(collect);
        dataLayer.push = (command) => collect(command);
      `,
      });
    },
  );
  await context.route('https://www.google-analytics.com/g/collect', (route) => {
    googleRequests++;
    commands.push(JSON.parse(route.request().postData()!));
    return route.fulfill({ status: 204 });
  });
  const views = () =>
    commands.filter(
      ([method, event]) => method === 'event' && event === 'page_view',
    );
  const frame = page.locator('iframe[title="Google Analytics"]');
  const settings = page.getByRole('button', { name: 'Настройки статистики' });
  const allow = page.getByRole('button', { name: 'Включить Google Analytics' });
  const refuse = page.getByRole('button', {
    name: 'Не включать Google Analytics',
  });
  await page.goto(
    portalOrigin + '/services?utm_source=vk&token=private#secret',
    {
      referer: 'https://example.test/member/private?secret=1',
    },
  );
  await expect(
    page.locator('iframe[title="Статистика посещений"]'),
  ).toHaveCount(1);
  await expect(frame).toHaveCount(0);
  expect(googleRequests).toBe(0);
  await settings.click();
  await refuse.click();
  await page.reload();
  await expect(settings).toBeVisible();
  await expect(frame).toHaveCount(0);
  expect(googleRequests).toBe(0);

  await settings.click();
  await allow.click();
  await expect.poll(() => views().length).toBe(1);
  expect(tagAttempts).toBe(2);
  expect(views()[0]).toMatchObject([
    'event',
    'page_view',
    {
      page_location: portalOrigin + '/services',
      page_title: 'РАУИ',
      page_referrer: '',
    },
    { canReadParent: false, referrer: '' },
  ]);
  expect(commands).toContainEqual([
    'consent',
    'update',
    {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    },
    { canReadParent: false, referrer: '' },
  ]);
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Отели России' })
    .click();
  await expect.poll(() => views().length).toBe(2);
  expect(views()[1]?.[2]).toMatchObject({
    page_location: portalOrigin + '/hotels',
  });
  await page.goto(portalOrigin + '/account?tab=messages&thread=private#secret');
  await expect(settings).toBeVisible();
  await expect(frame).toHaveCount(0);
  expect(views()).toHaveLength(2);

  await page.goto(portalOrigin + '/services');
  await expect.poll(() => views().length).toBe(3);
  await expect(frame).toHaveCount(1);
  await settings.click();
  await refuse.click();
  await expect(frame).toHaveCount(0);
  const before = googleRequests;
  await page.goto(portalOrigin + '/services');
  await expect(settings).toBeVisible();
  await expect(frame).toHaveCount(0);
  await expect(
    page.locator('iframe[title="Статистика посещений"]'),
  ).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  expect(googleRequests).toBe(before);
  expect(JSON.stringify(commands)).not.toMatch(
    /utm_source|token=|private|secret|\/account/,
  );
});

test('Google analytics is absent without runtime configuration', async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.GA4_MEASUREMENT_ID),
    'requires a loopback web server with the GA4 ID unset',
  );
  await page.goto(portalOrigin + '/services');
  await expect(page.getByRole('button', { name: 'Разрешить' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Включить Google Analytics' }),
  ).toHaveCount(0);
  await expect(page.locator('iframe[title="Google Analytics"]')).toHaveCount(0);
  await page.goto(portalOrigin + '/privacy');
  await expect(page.locator('#google-statistics')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
});

test('statistics choices remain reachable in a short mobile viewport', async ({
  page,
}) => {
  test.skip(
    !process.env.GA4_MEASUREMENT_ID,
    'requires a loopback web server with both statistics choices',
  );
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto(portalOrigin + '/services');
  const notice = page.getByRole('region', { name: 'Статистика посещений' });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      notice.evaluate((node) => node.scrollHeight > node.clientHeight),
    )
    .toBe(true);
  const disclosure = notice.locator('a[href="/privacy#statistics"]');
  await disclosure.scrollIntoViewIfNeeded();
  await expect(disclosure).toBeInViewport();
  const decline = notice.getByRole('button', {
    name: 'Не включать Google Analytics',
  });
  await decline.scrollIntoViewIfNeeded();
  await expect(decline).toBeInViewport();
  await page.waitForLoadState('networkidle');
});

test('the real SDK constructs sanitized pageview and goal requests inside the sandbox', async ({
  page,
  context,
}) => {
  const file = process.env.METRIKA_TEST_TAG_FILE;
  test.skip(!file, 'supply a local copy of the public Yandex tag.js');
  const sdk = await readFile(file!, 'utf8');
  const user = {
    id: 'private-user-id',
    role: 'buyer',
    display_name: 'Private Name',
    documentsAccepted: true,
  };
  let authenticated = false;
  await context.route(portalOrigin + '/api/v1/auth/me', (route) =>
    authenticated
      ? route.fulfill({ json: user })
      : route.fulfill({ status: 401, json: {} }),
  );
  await context.route(portalOrigin + '/api/v1/auth/login', (route) => {
    authenticated = true;
    return route.fulfill({ json: { user, csrfToken: 'private-session' } });
  });
  const requests: string[] = [];
  const pageUrls: string[] = [];
  const pageReferrers: (string | null)[] = [];
  await context.route(metrikaOrigin + '/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/metrika/tag.js')
      return route.fulfill({
        contentType: 'application/javascript',
        body: sdk,
      });
    requests.push(
      url.href,
      request.postData() || '',
      request.headers().referer || '',
    );
    pageUrls.push(url.searchParams.get('page-url') || '');
    pageReferrers.push(url.searchParams.get('page-ref'));
    return route.fulfill({
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': 'null',
        'Access-Control-Allow-Credentials': 'true',
      },
      body: JSON.stringify({ settings: {}, userData: {} }),
    });
  });
  await page.goto(
    portalOrigin +
      '/services?utm_source=vk&utm_campaign=private-user&token=private-token#private-fragment',
    { referer: 'https://www.example.com/member/private-account' },
  );
  await page.getByRole('button', { name: 'Разрешить' }).click();
  await expect
    .poll(() => pageUrls)
    .toContain(portalOrigin + '/services?utm_source=vk');
  expect(pageReferrers).toContain('https://www.example.com/');
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Войти в кабинет', exact: true })
    .click();
  await continueWithIdentifier(page, 'private-login@example.test');
  await page.getByLabel('Пароль', { exact: true }).fill('private-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Кабинет покупателя' }),
  ).toBeVisible();
  await expect.poll(() => pageUrls).toContain('goal://raui.ru/login_success');
  expect(
    pageUrls.filter((url) => url === 'goal://raui.ru/login_success'),
  ).toHaveLength(1);
  expect(decodeURIComponent(requests.join(' '))).not.toMatch(
    /private-|member\/|token=|utm_campaign=/,
  );
});
