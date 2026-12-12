const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const origin = 'http://127.0.0.1:44170';
const revision = 'a1fc75f8f22d05e542c5181f35f13d9547b20ebd';
const widths = [1440, 768, 375];
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const listingCases = [
  ['PUB-LISTING-ROOM', 'room', 'Комната', [
    ['Площадь комнаты, м²', '16'], ['Комнат в квартире', '3'],
  ]],
  ['PUB-LISTING-COUNTRY', 'country', 'Загородный дом', [
    ['Площадь, м²', '124'], ['Площадь участка, м²', '1000 (10 сот.)'], ['Количество спален', '3'],
  ]],
  ['PUB-LISTING-LAND', 'land', 'Земельный участок', [
    ['Площадь участка, м²', '1200 (12 сот.)'],
  ]],
  ['PUB-LISTING-NEW_BUILD', 'newBuild', 'Квартира в новостройке', [
    ['Срок сдачи ЖК', '3-й квартал 2028'], ['Отделка новостройки', 'Чистовая'], ['Вид договора', 'Долевое участие (214-ФЗ)'],
  ]],
  ['PUB-LISTING-OFFICE', 'office', 'Офис', [
    ['Тип коммерческого помещения', 'Офис'], ['Назначение здания', 'Бизнес-центр'], ['Доступ', 'По пропускам'],
  ]],
  ['PUB-LISTING-PARKING', 'parking', 'Машино-место', [
    ['Тип объекта', 'Машино-место'], ['Вид паркинга', 'Подземный'], ['Площадь, м²', '15'],
  ]],
].map(([id, key, title, facts]) => ({ id, type: 'listing', key, title: `Тест отката · ${title}`, facts }));
const cases = [
  { id: 'PUB-PROFILE-AGENT', type: 'profile', title: 'Тестовый риелтор отката', role: 'Агент по недвижимости' },
  { id: 'PUB-PROFILE-AGENCY', type: 'profile', title: 'Тестовое агентство отката', role: 'Агентство недвижимости' },
  ...listingCases,
  { id: 'support-status', type: 'support', title: 'Моё обращение' },
];

function exact(value) {
  return new RegExp('^' + value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
}

function resolveFixture(fixture) {
  const paths = new Set();
  return cases.map((entry) => {
    const candidate = entry.type === 'listing'
      ? `/listings/${fixture.listings?.public?.[entry.key]}`
      : fixture.routes?.[entry.id];
    const expected = new RegExp(entry.type === 'listing' ? `^/listings/${uuid}$`
      : entry.type === 'profile' ? `^/professionals/${uuid}\\?region=moscow$`
      : `^/support/status#${uuid}$`);
    assert.ok(typeof candidate === 'string' && expected.test(candidate), `Unexpected synthetic route for ${entry.id}`);
    assert.ok(!paths.has(candidate), `Repeated synthetic route for ${entry.id}`);
    paths.add(candidate);
    const route = new URL(candidate, origin);
    return { ...entry, route, evidencePath: route.pathname };
  });
}

async function saveScreenshot(page, directory, result, phase) {
  const filename = `${result.id}-${result.width}-${phase}.png`;
  await page.screenshot({ path: path.join(directory, filename), animations: 'disabled', fullPage: phase !== 'action' });
  result.screenshots[phase] = filename;
}

async function listing(page, entry, context) {
  const { expect, result, directory } = context;
  const main = page.getByRole('main');
  const details = main.locator('section').filter({ has: main.getByRole('heading', { name: 'Характеристики', exact: true }) });
  await expect(details.getByRole('heading', { name: 'Характеристики', exact: true })).toBeVisible();
  await expect(main.getByText('Синтетическое объявление для проверки чтения после обновления схемы.', { exact: true })).toBeVisible();
  await expect(main.locator('.price').first()).toHaveText(/^6\s500\s000\s*₽$/);
  for (const [label, value] of entry.facts) {
    const dt = details.locator('dt').filter({ hasText: exact(label) });
    const disclosure = details.locator('summary').filter({ hasText: exact('Все характеристики') });
    if (!(await dt.isVisible()) && await disclosure.isVisible() && !(await disclosure.locator('..').evaluate((node) => node.open))) {
      await disclosure.click();
    }
    await expect(dt).toBeVisible();
    await expect(dt.locator('xpath=../dd')).toHaveText(value);
    result.facts[label] = value;
  }
  const gallery = main.getByRole('region', { name: 'Фотографии', exact: true });
  const image = gallery.getByRole('img', { name: 'Фото недвижимости', exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  await saveScreenshot(page, directory, result, 'screen');
  const open = gallery.getByRole('button', { name: 'Открыть фотографию на весь экран', exact: true });
  const viewer = gallery.getByRole('dialog', { name: 'Просмотр фотографий', exact: true });
  await expect(viewer).toBeHidden();
  await open.click();
  await expect(viewer).toBeVisible();
  const viewerImage = viewer.getByRole('img');
  await expect(viewerImage).toBeVisible();
  await expect.poll(() => viewerImage.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  await saveScreenshot(page, directory, result, 'action');
  await viewer.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(viewer).toBeHidden();
  result.interaction = 'Фото загрузилось, полноэкранный просмотр открылся и закрылся';
}

async function profile(page, entry, context) {
  const { expect, result, directory } = context;
  const main = page.getByRole('main');
  await expect(main.getByText(entry.role, { exact: true }).first()).toBeVisible();
  await expect(main.locator('dt').filter({ hasText: exact('Услуги') }).locator('xpath=../dd')).toHaveText('Аренда');
  await expect(main.getByRole('region', { name: 'Регионы работы', exact: true }).getByText('Москва', { exact: true })).toBeVisible();
  const navigation = main.getByRole('navigation', { name: 'Разделы профиля', exact: true });
  await expect(navigation.getByRole('link', { name: /^Активные объявления/ })).toBeVisible();
  await saveScreenshot(page, directory, result, 'screen');
  if (entry.id === 'PUB-PROFILE-AGENT') {
    await expect(main.getByText('В недвижимости 9 лет', { exact: true })).toBeVisible();
    const certificates = main.getByRole('region', { name: 'Дипломы и сертификаты', exact: true });
    await expect(certificates.getByRole('link', { name: 'Синтетический документ public', exact: true })).toBeVisible();
    await expect(main.getByText('Синтетический документ private', { exact: true })).toHaveCount(0);
    await navigation.getByRole('link', { name: /^Отзывы/ }).click();
    await expect(main.getByRole('heading', { name: 'Рейтинг и отзывы клиентов', exact: true })).toBeVisible();
    assert.equal(new URL(page.url()).hash, '#professional-reviews');
    result.interaction = 'Показаны услуги, регион, стаж и открытый сертификат; ссылка «Отзывы» ведёт к разделу';
  } else {
    await navigation.getByRole('link', { name: /^Команда/ }).click();
    await expect(main.getByRole('heading', { name: 'Команда агентства', exact: true })).toBeVisible();
    assert.equal(new URL(page.url()).hash, '#agency-team');
    result.interaction = 'Показаны услуги и регион; ссылка «Команда» ведёт к разделу сотрудников';
  }
  await saveScreenshot(page, directory, result, 'action');
}

async function support(page, _entry, context) {
  const { expect, result, directory, statusRead } = context;
  const response = await statusRead;
  assert.ok([200, 201].includes(response.status()), 'Unexpected HTTP status for the read-only ticket lookup');
  assert.match(response.headers()['cache-control'] ?? '', /no-store/);
  result.lookupStatus = response.status();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Ответ поддержки', exact: true })).toBeVisible();
  await expect(main.getByText('Синтетическое обращение для проверки статуса после отката.', { exact: true })).toBeVisible();
  await expect(main.getByText('Проверка отката: обращение обработано.', { exact: true })).toBeVisible();
  await expect(main.getByRole('alert')).toHaveCount(0);
  await saveScreenshot(page, directory, result, 'screen');
  result.interaction = 'По синтетической личной ссылке прочитаны текст обращения и сохранённый ответ';
}

function redact(text, supportReceipt) {
  return supportReceipt ? String(text).replaceAll(supportReceipt, '[receipt]') : String(text);
}

async function runCase(browser, entry, width, directory, expect) {
  const browserContext = await browser.newContext({ baseURL: origin, viewport: { width, height: 900 }, locale: 'ru-RU', serviceWorkers: 'block' });
  const receipt = entry.type === 'support' ? entry.route.hash.slice(1) : '';
  const result = {
    id: entry.id, width, route: entry.evidencePath, title: entry.title,
    facts: {}, consoleErrors: [], pageErrors: [], httpErrors: [], unexpectedWrites: [], screenshots: {},
  };
  let page;
  try {
    const localReadOnlyPosts = new Set([
      '/api/v1/search', '/api/v1/search/map', '/api/v1/search/selection', '/api/v1/geo/travel-time/stations',
    ]);
    await browserContext.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (request.method() === 'POST' && localReadOnlyPosts.has(url.pathname)) return route.continue();
      if (request.method() === 'POST' && receipt && url.pathname === '/api/v1/support/tickets/status'
          && request.postDataJSON()?.receipt === receipt) return route.continue();
      if (request.method() === 'POST' && [
        '/api/v1/analytics/events', '/api/v1/analytics/public-events', '/api/v1/account/collections/recent',
      ].includes(url.pathname)) return route.fulfill({ status: 204 });
      result.unexpectedWrites.push({ path: url.pathname, method: request.method() });
      return route.abort();
    });
    page = await browserContext.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') result.consoleErrors.push(redact(message.text(), receipt));
    });
    page.on('pageerror', (error) => result.pageErrors.push(redact(error.message, receipt)));
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) {
        result.httpErrors.push({ path: url.pathname, method: response.request().method(), status: response.status() });
      }
    });
    const statusRead = receipt ? page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/v1/support/tickets/status' && response.request().method() === 'POST',
      { timeout: 12_000 }) : undefined;
    // Keep an early navigation failure from producing an unhandled rejected waiter.
    statusRead?.catch(() => undefined);
    const navigation = await page.goto(entry.route.href, { waitUntil: 'load' });
    result.documentStatus = navigation?.status() ?? null;
    assert.equal(result.documentStatus, 200);
    assert.ok(page.url() === entry.route.href, `Unexpected navigation for ${entry.id}`);
    await expect(page.getByRole('heading', { name: entry.title, level: 1, exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const check = { listing, profile, support }[entry.type];
    await check(page, entry, { expect, result, directory, statusRead });
    result.documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(result.documentWidth <= width + 2, `Layout overflow: ${result.documentWidth}px at viewport ${width}px`);
    assert.deepEqual(result.consoleErrors, []);
    assert.deepEqual(result.pageErrors, []);
    assert.deepEqual(result.httpErrors, []);
    assert.deepEqual(result.unexpectedWrites, []);
    result.status = 'confirmed-clean';
  } catch (error) {
    result.status = 'failed';
    result.failure = redact(error.message, receipt);
    if (page && !page.isClosed()) await saveScreenshot(page, directory, result, 'failure').catch(() => undefined);
  } finally {
    await browserContext.close();
  }
  return result;
}

async function main() {
  if (process.argv[2] === '--list') {
    console.log(JSON.stringify({ cases: cases.map(({ id }) => id), widths }));
    return;
  }
  const [fixturePath, output, caseId, widthText] = process.argv.slice(2);
  const playwrightPath = process.env.RAUI_QA_PLAYWRIGHT;
  assert.ok(fixturePath && output && playwrightPath && [fixturePath, output, playwrightPath].every(path.isAbsolute));
  assert.equal(process.env.RAUI_LAB_REVISION, revision);
  assert.ok(!caseId || caseId === 'all' || cases.some(({ id }) => id === caseId), 'Unknown case ID');
  assert.ok(!widthText || widthText === 'all' || widths.includes(Number(widthText)), 'Unknown viewport width');
  const fixture = resolveFixture(JSON.parse(await fs.readFile(fixturePath, 'utf8')));
  const selected = fixture.filter(({ id }) => !caseId || caseId === 'all' || id === caseId);
  const selectedWidths = widths.filter((width) => !widthText || widthText === 'all' || width === Number(widthText));
  const { chromium, expect } = require(playwrightPath);
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const report = {
    revision, origin, environment: 'exact production image on isolated synthetic schema 121',
    browser: browser.version(), widths: selectedWidths, rows: [],
  };
  try {
    for (const entry of selected) {
      for (const width of selectedWidths) report.rows.push(await runCase(browser, entry, width, output, expect));
    }
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  const failures = report.rows.filter((row) => row.status !== 'confirmed-clean');
  console.log(JSON.stringify({ complete: report.rows.length - failures.length, failures: failures.map(({ id, width }) => ({ id, width })) }));
  assert.equal(report.rows.length, selected.length * selectedWidths.length);
  assert.equal(failures.length, 0);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
