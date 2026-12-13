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
          window.ym = (...args) => fetch('https://mc.yandex.ru/watch/test', {
            method: 'POST', mode: 'no-cors', body: JSON.stringify([
              ...args, {
                inTopDocument: window === window.top,
                inputMask: document.body.classList.contains('ym-disable-keys')
              }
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
    { inTopDocument: true, inputMask: true },
  ]);
  expect(packets[1]?.[2]).toBe(
    portalOrigin + '/services?utm_source=yandex&utm_medium=cpc',
  );
  expect(packets[1]?.[3]).toMatchObject({ referer: 'https://yandex.ru/' });
  await page.getByRole('link', { name: 'Личный кабинет', exact: true }).click();
  await page.evaluate(() => {
    history.pushState(
      null,
      '',
      '/account?tab=messages&thread=private-thread#private-message',
    );
  });
  await expect
    .poll(() => packets.map((x) => x[2]))
    .toContain(portalOrigin + '/account/messages');
  await page.evaluate(() => {
    for (const goal of ['private-message', 'message_sent']) {
      window.dispatchEvent(
        new CustomEvent('raui-statistics-goal', { detail: goal }),
      );
    }
  });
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
  await expect
    .poll(() => packets.some((packet) => packet[1] === 'destruct'))
    .toBe(true);
  const count = packets.length;
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Настройки статистики' }),
  ).toBeVisible();
  expect(attempts).toBe(2);
  expect(packets).toHaveLength(count);
});

test('Webvisor loads directly on registration and address pages under CSP', async ({
  page,
  context,
}) => {
  const started: { path: string; top: boolean; webvisor: boolean }[] = [];
  const cspErrors: string[] = [];
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      /Content Security Policy/i.test(message.text()) &&
      /yandex|webvisor/i.test(message.text())
    )
      cspErrors.push(message.text());
  });
  await context.route(portalOrigin + '/api/v1/auth/me', (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  await context.route(metrikaOrigin + '/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/metrika/tag.js')
      return route.fulfill({
        contentType: 'application/javascript',
        body: `
          window.ym = (id, method, options) => {
            if (method === 'init') fetch('${metrikaOrigin}/watch/test', {
              method: 'POST', mode: 'no-cors', body: JSON.stringify({
                path: location.pathname, top: self === top, webvisor: options.webvisor
              })
            });
          };
        `,
      });
    if (url.pathname === '/watch/test')
      started.push(JSON.parse(route.request().postData()!));
    return route.fulfill({ status: 204 });
  });
  await page.goto(portalOrigin + '/account?action=register');
  expect(started).toEqual([]);
  await page.getByRole('button', { name: 'Разрешить' }).click();
  await expect
    .poll(() => started)
    .toContainEqual({ path: '/account', top: true, webvisor: true });
  await expect(
    page.locator('input[autocomplete="new-password"]').first(),
  ).toHaveClass(/ym-hide-content/);
  await expect(
    page.locator('head script[src*="mc.yandex.ru/metrika/tag.js"]'),
  ).toHaveCount(1);

  await page.goto(portalOrigin + '/account/listings/new');
  await expect
    .poll(() => started)
    .toContainEqual({
      path: '/account/listings/new',
      top: true,
      webvisor: true,
    });
  expect(cspErrors).toEqual([]);
});

test('GA4 and VK receive consented card events inside the statistics frame', async ({
  page,
  context,
}) => {
  test.skip(
    process.env.E2E_ANALYTICS_PROVIDERS !== 'true',
    'requires configured test provider IDs',
  );
  const loaded: string[] = [];
  for (const [pattern, provider] of [
    ['https://www.googletagmanager.com/**', 'ga'],
    ['https://top-fwz1.mail.ru/**', 'vk'],
  ] as const) {
    await context.route(pattern, (route) => {
      loaded.push(provider);
      return route.fulfill({
        contentType: 'application/javascript',
        body: 'void 0;',
      });
    });
  }
  await page.goto(portalOrigin + '/services?email=private');
  expect(loaded).toEqual([]);
  await page.getByRole('button', { name: 'Разрешить' }).click();
  await expect.poll(() => [...loaded].sort()).toEqual(['ga', 'vk']);
  const id = '1c377954-b149-45e8-90cd-1115c976028e';
  await page.evaluate((listingId) => {
    for (const ga of [true, false]) {
      window.dispatchEvent(
        new CustomEvent('raui-analytics', {
          detail: {
            category: 'listing',
            action: 'card_click',
            ga,
            listingId,
            email: 'private',
          },
        }),
      );
    }
  }, id);
  const frame = page
    .frames()
    .find((item) => item.url().endsWith('/visitor-statistics/frame'));
  expect(frame).toBeTruthy();
  await expect
    .poll(async () =>
      frame!.evaluate(() =>
        JSON.stringify({
          google: Reflect.get(window, 'dataLayer'),
          vk: Reflect.get(window, '_tmr'),
        }),
      ),
    )
    .toContain(id);
  const events = await frame!.evaluate(() => ({
    google: Array.from(Reflect.get(window, 'dataLayer'), (item) =>
      Array.from(item as ArrayLike<unknown>),
    ),
    vk: Reflect.get(window, '_tmr'),
  }));
  expect(events.google).toContainEqual([
    'event',
    'card_click',
    expect.objectContaining({
      listing_id: id,
      page_location: portalOrigin + '/services',
    }),
  ]);
  expect(events.vk).toContainEqual(
    expect.objectContaining({
      type: 'reachGoal',
      goal: 'card_click',
      params: { listing_id: id },
    }),
  );
  expect(JSON.stringify(events)).not.toContain('private');
});

test('the real SDK sends sanitized pageviews and goals from the portal document', async ({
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
        'Access-Control-Allow-Origin': portalOrigin,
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
