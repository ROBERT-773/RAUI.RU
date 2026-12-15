// Isolated partner cabinet supplement to visual-qa. The test service supplies only a fresh local session.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const { chromium } = createRequire(
  new URL('../apps/web/package.json', import.meta.url),
)('@playwright/test');
const web = 'http://127.0.0.1:38771',
  api = 'http://127.0.0.1:38772';
const check = (condition, msg) => {
  if (!condition) throw Error(msg);
};
const dims = [
  [390, 844],
  [320, 568],
  [768, 1024],
  [1280, 900],
];
export async function runCabinetQa({
  loginAgent,
  folder,
  quick = false,
  agency = false,
}) {
  const role = agency ? 'agency' : 'agent';
  mkdirSync(folder);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const report = {
    build: readFileSync(
      resolve(import.meta.dirname, '../apps/web/.next/BUILD_ID'),
      'utf8',
    ).trim(),
    role,
    results: [],
    complete: false,
  };
  function save() {
    writeFileSync(
      resolve(folder, 'results.json'),
      JSON.stringify(report, null, 2),
    );
    const table = report.results.map(
      (r) =>
        '| ' +
        [
          r.width,
          r.theme,
          r.shots
            .map(
              (s) => '[' + s.split('-').at(-1).split('.')[0] + '](' + s + ')',
            )
            .join(' · '),
          r.status,
          r.issues.join(', ') || 'Нет',
        ].join(' | ') +
        ' |',
    );
    writeFileSync(
      resolve(folder, 'REPORT.md'),
      [
        '# A020 · Кабинет ' + (agency ? 'агентства' : 'агента'),
        '',
        'Локальная сборка ' +
          report.build +
          '. Chrome и тестовая учётная запись, сессия через локальный API. На 768 и 1280 px проверяется боковое меню.',
        '',
        '| Ширина | Тема | Снимки | Результат | Ошибки |',
        '|---|---|---|---|---|',
        ...table,
        '',
        '[Координаты и результаты проверок](results.json)',
      ].join('\n'),
    );
  }
  try {
    for (const [width, height] of quick ? dims.slice(0, 1) : dims) {
      for (const theme of quick ? ['light'] : ['light', 'dark']) {
        const mobile = width <= 760;
        const ctx = await browser.newContext({
          locale: 'ru-RU',
          timezoneId: 'Europe/Moscow',
          viewport: { width, height },
          colorScheme: theme,
          deviceScaleFactor: 1,
          isMobile: mobile,
          hasTouch: mobile,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
        });
        const row = {
          width,
          height,
          theme,
          shots: [],
          states: [],
          issues: [],
          status: 'в работе',
        };
        report.results.push(row);
        let closing = false;
        const page = await ctx.newPage();
        page.setDefaultTimeout(10500);
        const issue = (msg) => {
          if (!closing && !row.issues.includes(msg)) row.issues.push(msg);
        };
        await ctx.routeWebSocket('**/*', (ws) => ws.close());
        await ctx.route('**/*', async (r) => {
          const q = r.request(),
            url = new URL(q.url());
          if (closing || url.origin !== web) return r.abort();
          if (!url.pathname.startsWith('/api/v1/')) return r.continue();
          const path = url.pathname.slice(4);
          try {
            const data = q.postDataBuffer();
            const response = await ctx.request.fetch(api + path + url.search, {
              method: q.method(),
              maxRedirects: 0,
              headers: { ...q.headers(), origin: web, referer: web + '/' },
              ...(data && { data }),
            });
            if (response.status() >= 400)
              issue(
                'API ' +
                  response.status() +
                  ' ' +
                  path.replace(/[a-f0-9-]{24,}/g, '…'),
              );
            if (path === '/v1/account/wallet')
              row.walletHttp = response.status();
            await r.fulfill({ response });
          } catch {
            await r.abort().catch(() => {});
          }
        });
        page.on('pageerror', (err) => issue('Ошибка страницы ' + err.name));
        const nav = page.getByRole('navigation', {
          name: 'Быстрая навигация кабинета',
        });
        const more = nav.getByRole('button', { name: 'Ещё' });
        const drawer = page.getByRole('dialog', { name: 'Разделы кабинета' });
        const link = (where, name) =>
          where.getByRole('link', { name, exact: true });
        const side = page.getByRole('navigation', {
          name: 'Разделы кабинета партнёра',
        });
        async function shot(state) {
          await page.evaluate(() =>
            globalThis.document.fonts.ready.then(() => true),
          );
          await page.waitForTimeout(280);
          const name = [role, width, theme, state].join('-') + '.png';
          await page.screenshot({
            path: resolve(folder, name),
            animations: 'disabled',
            scale: 'css',
          });
          row.shots.push(name);
          const geom = await page.evaluate(() => {
            const d = globalThis.document,
              w = globalThis.window;
            const shown = (el) =>
              el.getClientRects().length &&
              el.getBoundingClientRect().width > 0;
            const panel =
              d.querySelector('[role=dialog][aria-modal=true]') ||
              d.querySelector('[role=dialog]') ||
              d.querySelector('main') ||
              d.body;
            const tabs = d.querySelector(
              'nav[aria-label="Быстрая навигация кабинета"]',
            );
            const plus = tabs?.querySelector(
              '[aria-label="Разместить объявление"]',
            );
            const box = (el) => el.getBoundingClientRect();
            const hit = (el) => {
              const b = box(el);
              return el.contains(
                d.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2),
              );
            };
            const text = panel.innerText;
            const result = {
              overflow:
                d.documentElement.scrollWidth - d.documentElement.clientWidth,
              technical:
                /\b(?:undefined|NaN|Invalid Date)\b|\b\d{4}-\d\d-\d\d\b|,00\s*₽|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/i.test(
                  text,
                ),
              empty: !text.trim(),
              broken: [...panel.querySelectorAll('img')].some(
                (el) => shown(el) && el.complete && !el.naturalWidth,
              ),
              errors: [...panel.querySelectorAll('[role=alert]')].filter(
                (el) => shown(el) && el.innerText.trim(),
              ).length,
            };
            if (
              tabs &&
              shown(tabs) &&
              plus &&
              !panel.matches('[role=dialog]')
            ) {
              const glyph = plus.querySelector('svg'),
                b = box(glyph),
                r = box(tabs);
              const info = (a) => {
                const icon = a.querySelector('svg'),
                  text = a.querySelector('span'),
                  c = w.getComputedStyle(text);
                return [
                  box(icon).width,
                  box(icon).height,
                  w.getComputedStyle(icon).strokeWidth,
                  box(icon).top,
                  c.fontSize,
                  c.fontFamily,
                  c.fontWeight,
                  box(text).top,
                ];
              };
              const actions = [...tabs.children];
              const labels = actions.map((a) => a.innerText.trim());
              const bottom = Math.max(...actions.map((a) => box(a).bottom));
              const style = w.getComputedStyle(plus);
              Object.assign(result, {
                labels,
                top: r.top,
                plusTop: b.top,
                plusWidth: b.width,
                centerOffset: Math.abs(b.left + b.width / 2 - w.innerWidth / 2),
                labelColor: style.color,
                uniform: actions.every(
                  (a) => JSON.stringify(info(a)) === JSON.stringify(info(plus)),
                ),
                iconAndText: info(plus),
                flat:
                  style.backgroundImage === 'none' &&
                  style.boxShadow === 'none' &&
                  box(plus).top >= r.top,
                bottomGap: w.innerHeight - bottom,
                active: actions
                  .filter((a) => a.getAttribute('aria-current') === 'page')
                  .map((a) => a.innerText.trim()),
                targets:
                  actions.every(
                    (a) =>
                      hit(a) &&
                      box(a).height >= 44 &&
                      box(a).width >= 44 &&
                      box(a).left >= 0 &&
                      box(a).right <= w.innerWidth + 1 &&
                      a.scrollWidth <= a.clientWidth + 1,
                  ) && hit(glyph),
              });
            }
            return result;
          });
          row.states.push({ state, ...geom });
          if (
            geom.overflow > 1 ||
            geom.technical ||
            geom.empty ||
            geom.broken ||
            geom.errors
          )
            issue('Проверить экран ' + state);
          if (geom.labels) {
            if (
              geom.labels.join('/') !==
                'Главная/Объекты/Разместить/Клиенты/Ещё' ||
              !geom.targets ||
              geom.centerOffset > 1 ||
              geom.bottomGap < 0 ||
              !geom.uniform ||
              !geom.flat ||
              geom.plusWidth !== 21 ||
              geom.plusTop <= geom.top ||
              geom.active.length !== 1
            )
              issue('Геометрия или вкладки ' + state);
          }
        }
        const testEnd = async (state) => {
          await page.evaluate(() =>
            globalThis.scrollTo({
              top: globalThis.document.documentElement.scrollHeight,
              behavior: 'instant',
            }),
          );
          await page.waitForTimeout(150);
          const gap = await page.evaluate(() => {
            const d = globalThis.document;
            const tabs = d.querySelector(
              'nav[aria-label="Быстрая навигация кабинета"]',
            );
            const content = tabs.previousElementSibling;
            return (
              tabs.getBoundingClientRect().top -
              content.getBoundingClientRect().bottom
            );
          });
          row.states.push({ state, endGap: gap });
          if (gap < 0) issue('Перекрытие внизу ' + state);
          await page.evaluate(() =>
            globalThis.scrollTo({ top: 0, behavior: 'instant' }),
          );
        };
        try {
          await loginAgent(ctx, role);
          const res = await page.goto(web + '/account', {
            waitUntil: 'domcontentloaded',
          });
          check(res?.ok(), 'account');
          await (mobile ? nav : side).waitFor();
          await page.waitForTimeout(600);
          await shot('home');
          if (mobile) {
            const linkPost = link(nav, 'Разместить объявление');
            check(
              (await page
                .locator('a[href="/account/listings/new"]:visible')
                .count()) === 1,
              'duplicate',
            );
            const pressed = await linkPost.boundingBox();
            await page.mouse.move(
              pressed.x + pressed.width / 2,
              pressed.y + pressed.height / 2,
            );
            await page.mouse.down();
            const response = await linkPost.evaluate(
              (el) => globalThis.getComputedStyle(el).backgroundColor,
            );
            await page.mouse.move(1, 1);
            await page.mouse.up();
            row.pressed = response;
            check(response !== 'rgba(0, 0, 0, 0)', 'press');
            await testEnd('home');
            const cdp = await ctx.newCDPSession(page);
            await cdp.send('Emulation.setSafeAreaInsetsOverride', {
              insets: { bottom: 34 },
            });
            await shot('safe');
            check(row.states.at(-1).bottomGap >= 34, 'safe-area');
            await testEnd('safe');
            await cdp.send('Emulation.setSafeAreaInsetsOverride', {
              insets: { bottom: 0 },
            });
            await cdp.detach();
            await more.click();
            await drawer.waitFor();
            await link(drawer, 'Кошелёк').waitFor();
            await shot('more');
            row.sections = await drawer.locator('a,button').allInnerTexts();
            const sections = [
              'Кошелёк',
              'Главная',
              'Мои клиенты',
              'Мои объявления',
              'Аналитика',
              'Профиль и контакты',
              'XML-выгрузки',
              'Поиск недвижимости',
              'Чат',
              'Избранное',
              'Служба поддержки',
              ...(agency
                ? ['Моя компания', 'Сотрудники']
                : ['Моя карточка', 'Мои организации']),
            ];
            for (const entry of sections)
              check(
                row.sections.some((item) => item.trim() === entry),
                'missing ' + entry,
              );
            await drawer
              .getByRole('button', { name: 'Служба поддержки' })
              .scrollIntoViewIfNeeded();
            await shot('sections');
            await link(drawer, 'Кошелёк').scrollIntoViewIfNeeded();
            check(
              (await link(drawer, 'Кошелёк').count()) === 1,
              'wallet duplicate',
            );
          }
          await link(mobile ? drawer : side, 'Кошелёк').click();
          await page
            .getByRole('heading', { name: 'Баланс', exact: true })
            .waitFor();
          await page
            .getByRole('heading', { name: 'История операций', exact: true })
            .waitFor();
          check(
            new URL(page.url()).searchParams.get('section') === 'wallet' &&
              row.walletHttp === 200,
            'wallet HTTP',
          );
          await shot('wallet');
          if (mobile) {
            check(
              (await more.getAttribute('aria-current')) === 'page',
              'wallet current',
            );
            await testEnd('wallet');
            check(
              await more.evaluate(
                (el) =>
                  globalThis.getComputedStyle(el).backgroundColor !==
                  'rgba(0, 0, 0, 0)',
              ),
              'wallet highlight',
            );
            await more.click();
            check(
              (await link(drawer, 'Кошелёк').getAttribute('aria-current')) ===
                'page',
              'wallet current menu',
            );
            await shot('active');
            await page.keyboard.press('Escape');
            await drawer.waitFor({ state: 'hidden' });
            await link(nav, 'Клиенты').click();
            await page
              .getByRole('heading', { level: 1, name: 'Мои клиенты' })
              .waitFor();
            await shot('clients');
            await testEnd('clients');
            await link(nav, 'Объекты').click();
            await page
              .getByRole('heading', { level: 1, name: 'Мои объявления' })
              .first()
              .waitFor();
            await page.waitForTimeout(430);
            await shot('listings');
            await testEnd('listings');
            await link(nav, 'Главная').click();
            await page.waitForURL(web + '/account');
            await nav.waitFor();
            const plus = link(nav, 'Разместить объявление');
            check(
              (await plus.getAttribute('href')) === '/account/listings/new',
              'route',
            );
            await plus.locator('svg').click();
          } else {
            await page
              .locator('aside')
              .getByRole('link', { name: 'Разместить объявление', exact: true })
              .first()
              .click();
          }
          await page.waitForURL(web + '/account/listings/new');
          await page.locator('form.listing-wizard').waitFor();
          check(!(await nav.isVisible()), 'wizard tabs');
          await shot('wizard');
          row.status = row.issues.length ? 'перепроверить' : 'проверено';
        } catch (error) {
          issue(
            error.message
              .split('\n')[0]
              .replace(/[a-f0-9-]{24,}/g, '…')
              .slice(0, 100),
          );
          row.status = 'прервано';
          if (page.url().startsWith(web)) await shot('error').catch(() => {});
        } finally {
          closing = true;
          await page.close();
          await ctx.unrouteAll({ behavior: 'wait' });
          await ctx.close();
          save();
        }
        console.log(width, theme, row.status, row.issues);
        if (row.status === 'прервано' && row.shots.length < 2) break;
      }
      if (
        report.results.at(-1)?.status === 'прервано' &&
        report.results.at(-1).shots.length < 2
      )
        break;
    }
  } finally {
    await browser.close();
  }
  report.complete =
    report.results.length === (quick ? 1 : 8) &&
    report.results.every((item) => item.status === 'проверено');
  save();
  if (!report.complete) process.exitCode = 1;
}
