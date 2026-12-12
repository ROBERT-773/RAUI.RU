const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const [fixturePath, output] = process.argv.slice(2);
const playwright = process.env.RAUI_QA_PLAYWRIGHT;
assert.ok(path.isAbsolute(fixturePath) && path.isAbsolute(output) && path.isAbsolute(playwright));
const { chromium, expect } = require(playwright);
const origin = 'http://127.0.0.1:44170';
const revision = process.env.RAUI_LAB_REVISION;
assert.equal(revision, 'a1fc75f8f22d05e542c5181f35f13d9547b20ebd');
const sections = {
  deal: 'Сделка и адрес', property: 'Параметры квартиры', accessibility: 'Доступная среда',
  photos: 'Фото и видео', description: 'Название и описание', price: 'Цена и условия',
};
const widths = [1440, 768, 375];
const runCommand = promisify(execFile);
const labDatabase = process.env.RAUI_LAB_RATE_CONTAINER;
assert.match(labDatabase, /^raui-rb121-[A-Za-z0-9]{8}-pg$/);

async function check(browser, fixture, role, width) {
  const { email, password } = fixture.accounts[role];
  assert.equal(email, `rollback-${role}@e2e.test`);
  const listingId = fixture.listings[role].published;
  assert.match(listingId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  const editorPath = `/account/listings?listing=${listingId}&edit=1#listing-editor`;
  const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 900 }, locale: 'ru-RU' });
  const rows = [];
  const errors = { console: [], httpErrors: [], blockedMutations: [] };
  let documentStatus;
  try {
    const login = await context.request.post('/api/v1/auth/login', {
      headers: { origin, referer: origin + '/account' }, data: { email, password, transport: 'cookie' },
    });
    assert.equal(login.status(), 201);
    assert.equal((await login.json()).user.role, role);
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (request.method() === 'POST' && url.pathname === '/api/v1/geo/travel-time/stations') return route.continue();
      if (/^\/api\/v1\/analytics\/(events|public-events)$/.test(url.pathname)) return route.fulfill({ status: 204 });
      errors.blockedMutations.push({ path: url.pathname, method: request.method() });
      return route.abort();
    });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') errors.console.push(message.text());
    });
    page.on('pageerror', (error) => errors.console.push(error.message));
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) errors.httpErrors.push({ path: url.pathname, status: response.status() });
    });
    const response = await page.goto(editorPath);
    documentStatus = response.status();
    assert.equal(documentStatus, 200);
    const editor = page.locator('#listing-editor');
    await expect(editor.getByRole('heading', { name: 'Редактирование объявления', exact: true })).toBeVisible({ timeout: 15000 });
    await expect(editor.getByText('Загружаем редактор…', { exact: true })).toBeHidden({ timeout: 20000 });
    await expect(editor.locator('[data-listing-section="deal"]')).toBeVisible({ timeout: 18000 });
    await expect(page).toHaveURL(origin + editorPath);

    async function record(id, action) {
      const screenshot = `${id}-${width}.png`;
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(documentWidth <= width + 2);
      await page.screenshot({ path: path.join(output, screenshot), animations: 'disabled', fullPage: true });
      rows.push({ id, role, width, listingId, status: 'confirmed-clean', pageStatus: documentStatus,
        documentWidth, screenshot, action, ...Object.fromEntries(Object.entries(errors).map(([key, values]) => [key, [...values]])) });
    }
    if (role === 'owner') await record('owner-published-editor', 'Редактор нужного опубликованного объявления открыт');
    for (const [section, label] of Object.entries(sections)) {
      const panel = editor.locator(`[data-listing-section="${section}"]`);
      if (!(await panel.isVisible())) {
        await editor.getByRole('button', { name: label, exact: true }).click({ timeout: 9000 });
      }
      await expect(panel).toBeVisible({ timeout: 10000 });
      if (section === 'photos') {
        const image = panel.locator('img').first();
        await expect(image).toBeVisible({ timeout: 10000 });
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
      }
      await record(`${role}-published-editor-${section}`, `Раздел «${label}» открыт, данные доступны`);
    }

    if (role === 'owner') {
      const overview = await page.goto('/account/listings?status=published');
      assert.equal(overview.status(), 200);
      const title = 'Тестовая квартира отката owner published';
      const selection = page.getByRole('checkbox', { name: `Выбрать: ${title}`, exact: true });
      await expect(selection).toBeVisible({ timeout: 12000 });
      await selection.check();
      await expect(page.getByText('Выбрано 1', { exact: true })).toBeVisible();
      await record('owner-inventory-selection', 'Отмечена точная синтетическая строка. В панели отображается «Выбрано 1»');
    }
    for (const [key, values] of Object.entries(errors)) assert.deepEqual(values, [], key);
  } catch (error) {
    for (const row of rows) {
      if (row.console.length || row.httpErrors.length || row.blockedMutations.length) row.status = 'observed-evidence-incomplete';
    }
    rows.push({ role, width, status: 'failed', pageStatus: documentStatus, ...errors,
      failure: String(error.message).replaceAll(email, '[synthetic-email]').replaceAll(password, '[redacted]') });
  } finally {
    await context.close();
  }
  return rows;
}

async function main() {
  const fixture = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const report = { revision, origin, environment: 'isolated production image and synthetic 121 schema', browser: browser.version(), rows: [], rateBudget: [] };
  try {
    for (const role of ['owner', 'agent']) {
      for (const width of widths) {
        const budget = await runCommand('bash', [path.join(__dirname, 'editor-rate-budget.sh'), labDatabase], { timeout: 68000 });
        report.rateBudget.push({ role, width, ...JSON.parse(budget.stdout) });
        report.rows.push(...await check(browser, fixture, role, width));
      }
    }
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  const failures = report.rows.filter((row) => row.status !== 'confirmed-clean');
  console.log(JSON.stringify({ complete: report.rows.length - failures.length, failures: failures.filter((row) => row.failure) }));
  assert.equal(report.rows.length, 42);
  assert.equal(failures.length, 0);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
