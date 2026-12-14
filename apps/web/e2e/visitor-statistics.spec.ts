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
              registration_approval_state: 'approved',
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
  await page.getByRole('link', { name: 'Личный кабинет', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть чат', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Открыть переписку' }),
  ).toBeVisible();
  // Opening the drawer preserves the current URL. Exercise the dedicated
  // messages URL with the same private thread before sending the reply.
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
  await expect
    .poll(() => packets.map((x) => x[2]))
    .toContain(portalOrigin + '/account/messages');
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
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Настройки статистики' }).click();
  await page.getByRole('button', { name: 'Отказаться' }).click();
  await expect(
    page.locator('iframe[title="Статистика посещений"]'),
  ).toHaveCount(0);
  const count = packets.length;
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Настройки статистики' }),
  ).toBeVisible();
  expect([frames, packets.length]).toEqual([1, count]);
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
