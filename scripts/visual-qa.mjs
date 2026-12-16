// Public smoke test. Each URL gets an empty browser context. Never import user sessions.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = createRequire(
  new URL('../apps/web/package.json', import.meta.url),
)('@playwright/test');
const { values: options } = parseArgs({
  options: {
    live: { type: 'boolean' },
    origin: { type: 'string', default: 'http://127.0.0.1:3100' },
    api: { type: 'string' },
    screen: { type: 'string', default: 'all' },
    out: { type: 'string' },
    chrome: { type: 'boolean' },
    preview: { type: 'boolean' },
  },
});
const pages = {
  home: '/',
  location: '/',
  search: '/search',
  map: '/search?mode=map',
  sale: '/kupit',
  rent: '/snyat',
  region: '/region/moskva',
  professionals: '/professionals',
  services: '/services',
  prices: '/services/apartment-prices',
  hotels: '/hotels',
  hotelCity: '/hotels/cities/kazan',
  hotelDetail: '/hotels/cosmos-arbat',
  articles: '/articles',
  support: '/support',
  ticket: '/support/status',
  sitemap: '/sitemap',
  login: '/account',
  register: '/account?action=register',
  recovery: '/account/forgot-password',
  publish: '/account?action=publish',
  staff: '/admin/login',
};
const selected =
  options.screen === 'all' ? Object.keys(pages) : options.screen.split(',');
if (selected.some((x) => !Object.hasOwn(pages, x)))
  throw Error('Unknown screen. Use ' + Object.keys(pages).join(', '));
const official = 'https://raui.ru';
function loopback(input) {
  const u = new URL(input);
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ||
    u.protocol !== 'http:' ||
    u.href !== u.origin + '/'
  )
    throw Error('Expected HTTP loopback origin');
  return u.origin;
}
if (options.live && (options.preview || options.api))
  throw Error('Live and isolated preview are mutually exclusive');
const site =
  options.live || options.preview ? official : loopback(options.origin);
const web = loopback(options.origin);
const api = options.api ? loopback(options.api) : null;
const widths = [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1280, 900],
];
const themes = ['light', 'dark'];
const stage = options.live ? 'live' : options.preview ? 'preview' : 'local';
const buildPath = resolve(root, 'apps/web/.next/BUILD_ID');
const report = {
  stage,
  started: new Date().toISOString(),
  build:
    !options.live && existsSync(buildPath)
      ? readFileSync(buildPath, 'utf8').trim()
      : null,
  selected,
  expected: selected.length * widths.length * themes.length,
  complete: false,
  results: [],
};
const out = resolve(
  options.out || resolve(root, '.cache', 'visual-qa', stage + '-' + Date.now()),
);
mkdirSync(out, { recursive: true });
if (existsSync(resolve(out, 'results.json')))
  throw Error('Use a new report directory');
const rows = report.results;
const write = (name, body) => writeFileSync(resolve(out, name), body, 'utf8');
const flush = () =>
  write('results.json', JSON.stringify(report, null, 2) + '\n');
const priority = ['Критично', 'Средне', 'Косметика'];
function problem(row, level, kind, detail = '') {
  const key = [kind, detail].join(':');
  if (!row.issues.some((i) => i.key === key))
    row.issues.push({ level, kind, detail, key });
}
function finish() {
  report.complete =
    rows.length === report.expected && rows.every((r) => r.done);
  report.finished = new Date().toISOString();
  report.counts = priority.map((label, i) => ({
    label,
    rows: rows.filter((r) => r.issues.some((x) => x.level === i)).length,
  }));
  flush();
  const lines = [
    '# Визуальная проверка РАУИ',
    '',
    report.stage +
      ' · ' +
      rows.length +
      ' / ' +
      report.expected +
      ' · ' +
      (report.complete ? 'Прогон завершён' : 'Прогон прерван'),
    '',
    'Проверяются гостевые экраны. Кнопки внизу проверяются также после прокрутки. Отсутствие срабатываний не заменяет проверку сценария и ручной осмотр. В снимках скрыто содержимое карточек посетителей.',
    '',
    '| Страница | Ширина | Тема | HTTP | Снимки | Результат |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of rows)
    lines.push(
      '| ' +
        [
          r.screen,
          r.width,
          r.theme,
          r.http ?? 'нет ответа',
          r.shots.map((s, i) => '[' + (i + 1) + '](' + s + ')').join(' '),
          r.issues
            .map((i) => priority[i.level] + ' · ' + i.kind + ' ' + i.detail)
            .join('<br>') || (r.done ? 'Автопроверки пройдены' : 'Прервано'),
        ].join(' | ') +
        ' |',
    );
  write('REPORT.md', lines.join('\n') + '\n');
  if (!report.complete || rows.some((r) => r.issues.some((i) => i.level < 2)))
    process.exitCode = 1;
}
const browser = await chromium.launch({
  headless: true,
  ...(options.chrome ? { channel: 'chrome' } : {}),
});
async function verifyLocation({
  page,
  row,
  width,
  height,
  snap,
  inspect,
  site,
}) {
  const check = (v, why) => {
    if (!v) throw Error(why);
  };
  const dialog = page.getByRole('dialog', {
    name: 'Выбрать регион',
    exact: true,
  });
  const trigger = page.locator('.site-region-trigger');
  const open = async () => {
    await trigger.click();
    await dialog.waitFor();
  };
  const btn = (name) => dialog.getByRole('button', { name, exact: true });
  const active = () => dialog.locator('button[aria-pressed=true]');
  const group = dialog.getByRole('group', { name: 'Варианты выбора' });
  const input = dialog.getByRole('searchbox', { name: 'Город или регион' });
  const status = {};
  row.location = status;
  const initial = await trigger.innerText();
  const choices = await group.locator('button').allTextContents();
  status.count = choices.length;
  check(choices.length === 84 && new Set(choices).size === 84, 'catalog');
  check(
    choices.slice(0, 5).join('/') ===
      'Вся Россия/Москва/Санкт-Петербург/Московская область/Ленинградская область',
    'popular',
  );
  await btn('Ярославская область').click();
  check(await group.evaluate((el) => el.scrollTop > 0), 'scroll');
  await btn('Закрыть без изменений').click();
  check((await trigger.innerText()) === initial, 'close');
  await open();
  check((await active().innerText()).includes(initial), 'restore');
  await input.fill('ффыыыы');
  await dialog.getByText(/Ничего не найдено/).waitFor();
  await btn('Очистить поиск').click();
  check(await group.evaluate((el) => el.scrollTop === 0), 'scroll reset');
  await input.fill('Советск');
  check(
    (await group.getByRole('button', { name: /^Советск\s/ }).count()) === 3,
    'parents',
  );
  await snap('namesakes');
  status.namesakes = 3;
  await input.fill('Химки');
  const city = group.getByRole('button', { name: /Химки.*Московская область/ });
  await city.waitFor();
  const checkButtons = async () => {
    for (const name of ['Применить', 'Отмена']) {
      const el = btn(name);
      check(
        await el.evaluate((button) => {
          const r = button.getBoundingClientRect();
          return (
            r.height >= 44 &&
            r.bottom <= globalThis.innerHeight + 1 &&
            button.contains(
              button.ownerDocument.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2,
              ),
            )
          );
        }),
        'footer ' + name,
      );
    }
  };
  await checkButtons();
  const checkCity = async (state) => {
    const position = await city.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const clip = el.closest('[role=group]').getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const hit = [
        rect.top + 2,
        rect.top + rect.height / 2,
        rect.bottom - 2,
      ].every((y) => el.contains(el.ownerDocument.elementFromPoint(x, y)));
      return {
        top: rect.top,
        bottom: rect.bottom,
        limit: clip.bottom,
        visible:
          rect.height >= 44 &&
          rect.top >= clip.top &&
          rect.bottom <= clip.bottom &&
          hit,
      };
    });
    status[state] = position;
    check(position.visible, 'city clipped at ' + state);
  };
  await checkCity('fullHeight');
  if (width < 640) {
    await page.setViewportSize({ width, height: Math.round(height * 0.52) });
    await page.waitForTimeout(140);
    check(
      await dialog.evaluate((el) => {
        const b = el.getBoundingClientRect();
        const list = el.querySelector('[role=group]');
        return (
          b.bottom <= globalThis.innerHeight + 1 &&
          b.top >= -1 &&
          list.clientHeight >= 44 &&
          el.scrollWidth <= el.clientWidth + 1
        );
      }),
      'keyboard resize',
    );
    await checkCity('keyboard');
    await checkButtons();
    await snap('keyboard');
    await inspect('keyboard');
    await city.click();
    check((await active().innerText()).includes('Химки'), 'tap with keyboard');
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    status.resized = true;
  } else await city.click();
  await checkButtons();
  status.selected = await city.evaluate((el) => {
    const style = globalThis.getComputedStyle(el);
    return {
      foreground: style.color,
      background: style.backgroundColor,
      frame: style.boxShadow,
      check: !!el.querySelector('svg'),
    };
  });
  check(
    status.selected.check && status.selected.frame !== 'none',
    'selected row',
  );
  await snap('found');
  await inspect('found');
  check((await active().innerText()).includes('Химки'), 'city');
  const search = async (action, code, locality) => {
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v1/search' &&
        r.request().method() === 'POST',
      { timeout: 12000 },
    );
    await action();
    const r = await response;
    const data = r.request().postDataJSON();
    check(r.ok(), 'search HTTP ' + r.status());
    check(
      data.regionCode === code && data.locality === locality,
      'search body',
    );
    const p = new URL(page.url()).searchParams;
    check(
      p.get('region') === (code || 'all') &&
        (p.get('locality') || undefined) === locality,
      'query',
    );
    await page
      .getByRole('button', {
        name: 'Выбрать регион: ' + (locality || 'Вся Россия'),
        exact: true,
      })
      .waitFor();
    await page.waitForTimeout(400);
    const fields = await page
      .locator('main [name=regionCode],main [name=locality]')
      .evaluateAll((els) =>
        Object.fromEntries(els.map((e) => [e.name, e.value])),
      );
    check(fields.regionCode === (code || ''), 'region filter');
    check(fields.locality === (locality || ''), 'city filter');
    (status.search ??= []).push({
      code: code || 'all',
      locality,
      status: r.status(),
      fields,
    });
  };
  const apply = () => btn('Применить').click();
  const reload = () => page.reload({ waitUntil: 'domcontentloaded' });
  await search(apply, 'moscow_oblast', 'Химки');
  const deny = page
    .locator('.visitor-statistics-choice')
    .getByRole('button', { name: 'Отказаться', exact: true });
  if (await deny.isVisible()) await deny.click();
  await search(reload, 'moscow_oblast', 'Химки');
  await page.getByRole('heading', { name: /Химки/, level: 1 }).waitFor();
  await snap('applied');
  await snap('results');
  await open();
  check((await active().innerText()).includes('Химки'), 'saved');
  await btn('Вся Россия').click();
  await snap('country');
  await inspect('country');
  await btn('Отмена').click();
  await open();
  check((await active().innerText()).includes('Химки'), 'cancel');
  await btn('Закрыть без изменений').click();
  await page.goto(site + '/', { waitUntil: 'domcontentloaded' });
  const link = page.getByRole('link', {
    name: /Объявления · Химки, Московская область/,
  });
  await link.waitFor();
  check(
    new URL(await link.getAttribute('href'), site).searchParams.get(
      'locality',
    ) === 'Химки',
    'geography',
  );
  check(
    (await page
      .locator('#home-property-search [name=locality]')
      .inputValue()) === 'Химки',
    'home filters',
  );
  status.geography = true;
  await open();
  await btn('Вся Россия').click();
  await search(apply);
  await search(reload);
  check(
    (await page
      .locator('main [name=regionCode] option:checked')
      .innerText()) === 'Вся Россия',
    'reset label',
  );
  check(
    await page.evaluate(
      () =>
        !globalThis.localStorage.getItem('raui-search-locality') &&
        globalThis.localStorage.getItem('raui-search-region') === '',
    ),
    'reset storage',
  );
  await snap('reset');
  await open();
  check((await active().innerText()) === 'Вся Россия', 'reset');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  status.reset = true;
}
async function examine(screen, width, height, theme) {
  const row = {
    screen,
    width,
    height,
    theme,
    issues: [],
    shots: [],
    states: [],
    done: false,
  };
  rows.push(row);
  const ctx = await browser.newContext({
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width, height },
    colorScheme: theme,
    deviceScaleFactor: 1,
    isMobile: width < 768,
    hasTouch: width < 768,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7500);
  let shuttingDown = false;
  await ctx.routeWebSocket('**/*', (ws) => {
    const url = new URL(ws.url());
    if (
      stage === 'local' &&
      url.host === new URL(web).host &&
      ['/_next/hmr', '/_next/webpack-hmr'].includes(url.pathname)
    )
      ws.connectToServer();
    else ws.close();
  });
  await ctx.route('**/*', async (r) => {
    const q = r.request(),
      url = new URL(q.url()),
      p = url.pathname;
    const searchRead =
      q.method() === 'POST' &&
      (p === '/api/v1/search' ||
        (screen === 'map' && p === '/api/v1/search/map')) &&
      !url.search &&
      ['map', 'search', 'sale', 'rent', 'region', 'location'].includes(screen);
    if (
      options.live &&
      url.origin === 'https://tile.openstreetmap.org' &&
      q.resourceType() === 'image' &&
      /^\/\d+\/\d+\/\d+\.png$/.test(p) &&
      !url.search
    )
      return r.continue();
    if (
      shuttingDown ||
      url.origin !== site ||
      (!['GET', 'HEAD'].includes(q.method()) && !searchRead) ||
      /\/(track|logout|analytics|events|impressions|view|click|statistics|history|social|visitor-statistics)(\/|$)/.test(
        p,
      )
    )
      return r.abort();
    if (options.live || (site === web && !p.startsWith('/api/v1/')))
      return r.continue();
    const address =
      (api && p.startsWith('/api/v1/') ? api + p.slice(4) : web + p) +
      url.search;
    try {
      const response = await r.fetch({
        url: address,
        ...(api && p.startsWith('/api/v1/')
          ? { headers: { ...q.headers(), origin: web, referer: web + '/' } }
          : {}),
        maxRedirects: 0,
        timeout: 18000,
      });
      await r.fulfill({ response });
    } catch {
      if (!shuttingDown)
        problem(row, 1, 'Сбой локальной загрузки', q.resourceType());
      await r.abort().catch(() => {});
    }
  });
  page.on('pageerror', (err) => {
    if (!shuttingDown) problem(row, 1, 'Ошибка страницы', err.name);
  });
  page.on('response', (resp) => {
    if (shuttingDown) return;
    const code = resp.status(),
      u = new URL(resp.url());
    if (code >= 500 || code === 429)
      problem(
        row,
        resp.request().isNavigationRequest() ? 0 : 1,
        'Ошибка ответа',
        code + ' ' + resp.request().resourceType(),
      );
    if (/\/maps\/yandex\/|openstreetmap\.org/.test(u.href)) {
      row.tiles ??= {};
      row.tiles[code] = (row.tiles[code] ?? 0) + 1;
      if (code >= 400) problem(row, 1, 'Карта', String(code));
    }
  });
  async function snap(state) {
    const name = [screen, width, theme, state].join('-') + '.png';
    await page.screenshot({
      fullPage: state === 'results',
      path: resolve(out, name),
      animations: 'disabled',
      scale: 'css',
      mask: [
        page.locator(
          'article:visible,.leaflet-marker-pane,.leaflet-tooltip-pane,[data-profile-card]',
        ),
      ],
      maskColor: '#dfe8f3',
    });
    row.shots.push(name);
  }
  async function inspect(state) {
    const v = await page.evaluate(
      async ({ state, screen }) => {
        const d = globalThis.document,
          w = globalThis.window;
        const rect = (e) => e.getBoundingClientRect();
        const visible = (e) =>
          e &&
          e.getClientRects().length &&
          (!e.checkVisibility ||
            e.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            })) &&
          !e.closest('[aria-hidden=true]') &&
          rect(e).width > 2 &&
          rect(e).height > 2 &&
          w.getComputedStyle(e).visibility !== 'hidden' &&
          Number(w.getComputedStyle(e).opacity) !== 0;
        const all = (selector, node = d) =>
          Array.from(node.querySelectorAll(selector)).filter(visible);
        const dialog = all('dialog[open],[aria-modal=true][role=dialog]')[0];
        const main = dialog || all('main')[0] || d.body;
        const label = (e) =>
          (e.getAttribute('aria-label') || e.innerText || e.name || e.tagName)
            .trim()
            .replace(/\s+/g, ' ')
            .replace(
              /[\w.-]+@[\w.-]+|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi,
              '…',
            )
            .slice(0, 42);
        const text = main.innerText.trim();
        const isBusy = (e) => e.matches('[aria-busy=true], [role=status]');
        const empty = all('section, article, [role=region]', main).filter(
          (e) =>
            rect(e).height > 70 &&
            !e.textContent.trim() &&
            !isBusy(e) &&
            !e.querySelector(
              'img,svg,video,iframe,canvas,form,button,.leaflet-pane',
            ) &&
            w.getComputedStyle(e).backgroundImage === 'none',
        ).length;
        const images = all('img').filter(
          (e) =>
            rect(e).top < w.innerHeight &&
            rect(e).bottom > 0 &&
            e.complete &&
            e.naturalWidth === 0,
        ).length;
        const excluded = dialog
          ? null
          : all('nav[aria-label="Нижняя навигация"]')[0];
        const navTop = excluded ? rect(excluded).top : w.innerHeight;
        const selector =
          'button,a[href],input:not([type=hidden]),textarea,select,summary,[role=button]';
        const targets = all(selector, main).filter(
          (e) =>
            !e.closest('[inert],[hidden],.leaflet-control-container') &&
            rect(e).height > 12 &&
            rect(e).width > 12 &&
            !e.matches(':disabled'),
        );
        const issues = [];
        const fixedAt = (el, x, y) => {
          const stack = d.elementsFromPoint(x, y);
          // Skip descendants clipped by a closed disclosure, slider or scrollable parent.
          if (!stack.some((n) => n === el || el.contains(n))) return '';
          let hit = stack[0];
          if (!hit || el.contains(hit) || hit.contains(el)) return '';
          if (hit.closest('label')?.control === el) return '';
          while (hit && hit !== d.body) {
            const style = w.getComputedStyle(hit);
            if (hit === dialog || hit.contains(el)) return '';
            if (['fixed', 'sticky'].includes(style.position))
              return hit === excluded
                ? 'нижняя панель'
                : hit.matches('.visitor-statistics-choice')
                  ? 'баннер'
                  : 'закреплённый блок';
            hit = hit.parentElement;
          }
          return '';
        };
        const conflicts = (el) => {
          const b = rect(el);
          const x = b.x + b.width / 2;
          if (
            x < 0 ||
            x > w.innerWidth ||
            b.top >= w.innerHeight ||
            b.bottom <= 0
          )
            return '';
          for (const y of [b.top + 3, b.y + b.height / 2, b.bottom - 3]) {
            if (y < 0 || y >= w.innerHeight) continue;
            const name = fixedAt(el, x, y);
            if (name) return name;
          }
          return '';
        };
        const top = targets
          .filter((el) => conflicts(el))
          .map((el) => [el, conflicts(el)]);
        const after = [];
        if (!dialog && excluded) {
          for (const el of targets.slice(-2))
            if (!top.some(([t]) => t === el)) top.push([el, '']);
        }
        const navBad = excluded
          ? all('a,button', excluded).some(
              (e) =>
                conflicts(e) ||
                rect(e).bottom > w.innerHeight + 1 ||
                rect(e).left < 0,
            )
          : false;
        const banner = !dialog && all('.visitor-statistics-choice')[0];
        const bannerBad =
          banner &&
          all('button', banner).some(
            (b) => rect(b).bottom > navTop + 1 || conflicts(b),
          );
        const controls = all(
          'button,a[href],input:checked+span,h1,h2,h3',
          main,
        ).filter(
          (e) =>
            (screen === 'sitemap' || rect(e).top < w.innerHeight) &&
            rect(e).height > 15,
        );
        const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
        const lum = (c) =>
          c
            .slice(0, 3)
            .map((v) => {
              v /= 255;
              return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            })
            .reduce((a, b, i) => a + b * [0.2126, 0.7152, 0.0722][i], 0);
        const low = [];
        for (const e of controls) {
          const css = w.getComputedStyle(e);
          const fg = rgb(css.color);
          // A transparent heading takes its background from the enclosing card.
          let layer = css;
          let bg = rgb(layer.backgroundColor);
          let parent = e.parentElement;
          while (parent && bg[3] === 0 && layer.backgroundImage === 'none') {
            layer = w.getComputedStyle(parent);
            bg = rgb(layer.backgroundColor);
            parent = parent.parentElement;
          }
          if (
            !e.innerText.trim() ||
            bg[3] === 0 ||
            bg.length < 3 ||
            layer.backgroundImage !== 'none' ||
            (bg[3] ?? 1) < 1 ||
            e.matches(':disabled')
          )
            continue;
          const ratio =
            (Math.max(lum(fg), lum(bg)) + 0.05) /
            (Math.min(lum(fg), lum(bg)) + 0.05);
          const large =
            parseFloat(css.fontSize) >= 24 ||
            (parseFloat(css.fontSize) >= 18.66 &&
              Number(css.fontWeight) >= 700);
          if (ratio < (large && screen !== 'sitemap' ? 3 : 4.5))
            low.push([label(e), Number(ratio.toFixed(2))]);
        }
        const misplaced = (s) =>
          s.some((e) => rect(e).left < -1 || rect(e).right > w.innerWidth + 1);
        const overflow = Math.max(
          d.documentElement.scrollWidth - d.documentElement.clientWidth,
          dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
        );
        const home = screen === 'home';
        const active = home
          ? d.querySelector('#home-property-search [name=deal]:checked+span')
          : null;
        const color = active
          ? w.getComputedStyle(active).backgroundColor
          : null;
        const header = home ? d.querySelector('.site-post-action') : null;
        const wrongColor =
          home &&
          (!header ||
            !active ||
            color !== w.getComputedStyle(header).backgroundColor ||
            !['rgb(32, 79, 131)', 'rgb(36, 92, 152)'].includes(color));
        const initialCTA =
          home &&
          !!excluded &&
          targets
            .filter(
              (e) =>
                e.matches(
                  '[name=filters],[name=mode],a[href="/account?action=publish"],a[href="/account?action=register"]',
                ) &&
                rect(e).top < navTop &&
                rect(e).bottom > navTop + 1,
            )
            .map(label);
        // A row entirely below the usable viewport is checked after scrolling.
        // Only a partially visible row is clipped on the initial screen.
        const blocked = top
          .filter(
            ([el, part]) =>
              part && (part !== 'нижняя панель' || rect(el).top < navTop),
          )
          .map(([e, part]) => [label(e), part]);
        const oldScroll = dialog?.scrollTop || 0;
        for (const [el, part] of top.slice(0, 16)) {
          el.scrollIntoView({
            block: 'center',
            behavior: 'instant',
            inline: 'nearest',
          });
          await new Promise((resolve) =>
            w.requestAnimationFrame(() => resolve()),
          );
          const still = conflicts(el);
          if (still) {
            el.scrollIntoView({
              block: 'start',
              behavior: 'instant',
              inline: 'nearest',
            });
            await new Promise((resolve) => w.requestAnimationFrame(resolve));
            if (conflicts(el)) after.push([label(el), still, part]);
          }
        }
        if (dialog) dialog.scrollTop = oldScroll;
        w.scrollTo({ top: 0, behavior: 'instant' });
        if (!text && !main.querySelector('canvas,.leaflet-container'))
          issues.push('Пустой экран');
        if (
          /Application error|Internal Server Error|Что-то пошло не так|произошла непредвиденная ошибка/i.test(
            text,
          )
        )
          issues.push('Аварийный экран');
        if (overflow > 1) issues.push('Горизонтальная прокрутка');
        if (navBad) issues.push('Перекрыта навигация');
        if (bannerBad) issues.push('Перекрыто действие баннера');
        return {
          state,
          overflow,
          issues,
          blocked,
          after,
          empty,
          images,
          low,
          initialCTA,
          color,
          wrongColor,
          banner: !!banner,
          controls: targets.length,
          unbounded: misplaced(controls),
          technical:
            /\b(?:undefined|NaN|Invalid Date)\b|\b\d{4}-\d\d-\d\d\b|,00\s*₽|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/i.test(
              text,
            ),
        };
      },
      { state, screen },
    );
    row.states.push(v);
    for (const name of v.issues) problem(row, 0, name);
    for (const [el, why] of v.after)
      problem(row, 0, 'Действие недоступно после прокрутки', el + ' · ' + why);
    for (const [el, why] of v.blocked)
      problem(
        row,
        screen === 'home' && why === 'баннер' ? 0 : 1,
        'Пересечение при открытии',
        el + ' · ' + why,
      );
    if (v.initialCTA?.length)
      problem(row, 0, 'Главная кнопка под меню', v.initialCTA.join(', '));
    if (v.empty) problem(row, 1, 'Пустой блок', String(v.empty));
    if (v.images) problem(row, 1, 'Повреждённое изображение', String(v.images));
    if (v.technical) problem(row, 1, 'Служебное значение или неверный формат');
    if (v.unbounded) problem(row, 1, 'Элемент выходит за границу');
    for (const [el, val] of v.low)
      problem(row, 1, 'Низкий контраст', el + ' ' + val);
    if (v.wrongColor)
      problem(
        row,
        2,
        'Активная вкладка отличается от Sapphire',
        v.color ?? 'нет',
      );
  }
  try {
    const resp = await page.goto(site + pages[screen], {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    row.http = resp?.status();
    if (row.http !== 200) problem(row, 0, 'HTTP страницы', String(row.http));
    await page.evaluate(() => globalThis.document.fonts.ready.then(() => true));
    if (['login', 'publish', 'register'].includes(screen))
      await page
        .getByRole('dialog')
        .first()
        .waitFor({ state: 'visible', timeout: 6500 })
        .catch(() => problem(row, 1, 'Проверить открытие формы'));
    if (screen === 'ticket')
      await page
        .getByRole('main')
        .getByRole('link', { name: 'В поддержку', exact: true })
        .waitFor({ timeout: 8000 })
        .catch(() =>
          problem(row, 1, 'Нет подсказки для входа без личной ссылки'),
        );
    if (screen === 'map')
      await page
        .locator('.leaflet-container')
        .first()
        .waitFor({ timeout: 8000 })
        .catch(() => problem(row, 1, 'Карта не появилась'));
    if (['search', 'sale', 'rent', 'region'].includes(screen))
      await page
        .getByRole('status', { name: 'Количество объявлений' })
        .waitFor({ timeout: 15000 })
        .catch(() => problem(row, 1, 'Нужна проверка загрузки выдачи'));
    await page.waitForTimeout(screen === 'map' ? 1400 : 520);
    if (screen === 'location') {
      await page.locator('.site-region-trigger').click();
      await page
        .getByRole('dialog', { name: 'Выбрать регион', exact: true })
        .waitFor();
    }
    await snap('initial');
    await inspect('initial');
    if (screen === 'location' && !options.live) {
      await verifyLocation({ page, row, width, height, snap, inspect, site });
    } else if (screen === 'location') {
      const dialog = page.getByRole('dialog', {
        name: 'Выбрать регион',
        exact: true,
      });
      const region = dialog.locator('select[name=region]');
      const choices = await region.locator('option').allTextContents();
      row.location = { count: choices.length, distinct: new Set(choices).size };
      if (choices.length < 2 || new Set(choices).size !== choices.length)
        problem(row, 0, 'Пустой каталог или дубль региона');
      const current = await region.inputValue();
      await region.selectOption({ index: choices.length - 1 });
      await snap('selected');
      await inspect('selected');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.site-region-trigger').click();
      await dialog.waitFor();
      if ((await region.inputValue()) !== current)
        problem(row, 0, 'Отмена сохранила регион');
    }
    const deny = page
      .locator('.visitor-statistics-choice')
      .getByRole('button', { name: 'Отказаться', exact: true });
    if (
      !(await page.getByRole('dialog').first().isVisible()) &&
      (await deny.isVisible())
    ) {
      await deny.click();
      await page.waitForTimeout(140);
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      await snap('dismissed');
      await inspect('dismissed');
    }
    row.done = true;
  } catch (e) {
    problem(
      row,
      0,
      'Проверка прервана',
      e.name + ' ' + e.message.split('\n')[0].slice(0, 95),
    );
    await snap('error').catch(() => {});
  } finally {
    shuttingDown = true;
    await page.close();
    await ctx.unrouteAll({ behavior: 'wait' });
    await ctx.close();
    flush();
  }
  console.log(
    screen,
    width,
    theme,
    row.http,
    row.issues.map((x) => x.level + ' ' + x.kind + ' ' + x.detail).join(', '),
  );
}
try {
  for (const screen of selected)
    for (const [width, height] of widths)
      for (const theme of themes) {
        await examine(screen, width, height, theme);
        if (options.live) await pause(250);
      }
} finally {
  await browser.close();
  finish();
}
