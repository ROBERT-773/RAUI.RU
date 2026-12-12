const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const origin = 'http://127.0.0.1:44170';
const revision = 'a1fc75f8f22d05e542c5181f35f13d9547b20ebd';
const viewportWidths = [1440, 768, 375];
const ids = ['agent-inventory-actions', 'agent-inventory-selection', 'agent-published-editor'];
const title = 'Тестовая квартира отката agent published';
const playwrightPath = process.env.RAUI_QA_PLAYWRIGHT;
const rateContainer = process.env.RAUI_LAB_RATE_CONTAINER;
const runCommand = promisify(execFile);

async function check(browser, expect, fixture, width, directory) {
  const { email, password } = fixture.accounts.agent;
  assert.equal(email, 'rollback-agent@e2e.test');
  const listingId = fixture.listings.agent.published;
  assert.match(listingId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 900 }, locale: 'ru-RU' });
  const rows = [];
  const errors = { consoleErrors: [], pageErrors: [], httpErrors: [], unexpectedWrites: [] };
  const redact = (value) => String(value).replaceAll(email, '[synthetic-email]').replaceAll(password, '[redacted]');
  let page;
  let status;
  let current = ids[0];
  try {
    const login = await context.request.post('/api/v1/auth/login', {
      headers: { origin, referer: origin + '/account' }, data: { email, password, transport: 'cookie' },
    });
    assert.equal(login.status(), 201);
    assert.equal((await login.json()).user.role, 'agent');
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (request.method() === 'POST' && url.pathname === '/api/v1/geo/travel-time/stations') return route.continue();
      if (request.method() === 'POST' && /^\/api\/v1\/analytics\/(events|public-events)$/.test(url.pathname)) {
        return route.fulfill({ status: 204 });
      }
      errors.unexpectedWrites.push({ path: url.pathname, method: request.method() });
      return route.abort();
    });
    page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') errors.consoleErrors.push(redact(message.text()));
    });
    page.on('pageerror', (error) => errors.pageErrors.push(redact(error.message)));
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) errors.httpErrors.push({ path: url.pathname, status: response.status() });
    });

    async function record(id, action) {
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(documentWidth <= width + 2, `Layout overflow: ${documentWidth}px at viewport ${width}px`);
      const screenshot = `${id}-${width}.png`;
      await page.screenshot({ path: path.join(directory, 'screenshots', screenshot), animations: 'disabled', fullPage: true });
      rows.push({ id, role: 'agent', width, status: 'confirmed-clean', screenshot: `screenshots/${screenshot}`,
        documentStatus: status, documentWidth, listingId, action });
    }

    const navigation = await page.goto('/account/listings?status=published');
    status = navigation?.status();
    assert.equal(status, 200);
    await expect(page.getByRole('heading', { name: 'Список объявлений', exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible({ timeout: 15000 });
    const trigger = page.getByRole('button', { name: `Действия: ${title}`, exact: true });
    const menu = page.getByRole('dialog', { name: `Действия: ${title}`, exact: true });
    const edit = menu.getByRole('button', { name: `Редактировать: ${title}`, exact: true });
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(menu).toBeVisible();
    await expect(edit).toBeEnabled();
    await expect(menu.getByRole('link', { name: `Открыть в каталоге: ${title} (в новой вкладке)`, exact: true }))
      .toHaveAttribute('href', `/listings/${listingId}`);
    await record(current, 'Открыто меню точной строки. Видны доступное редактирование и ссылка на этот объект в каталоге.');
    await menu.getByRole('button', { name: 'Закрыть меню', exact: true }).click();
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();

    current = ids[1];
    const checkbox = page.getByRole('checkbox', { name: `Выбрать: ${title}`, exact: true });
    const toolbar = page.getByRole('region', { name: 'Выбор объявлений', exact: true });
    const count = toolbar.getByText('Выбрано 1', { exact: true });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).toBeEnabled();
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    await expect(count).toBeVisible();
    await expect(toolbar.getByRole('list', { name: 'Действия с выбранными', exact: true })).toBeVisible();
    await record(current, 'Отмечена точная строка. Видны «Выбрано 1» и панель групповых действий.');
    await toolbar.getByRole('button', { name: 'Отменить', exact: true }).click();
    await expect(count).toBeHidden();
    await expect(checkbox).not.toBeChecked();

    current = ids[2];
    await trigger.click();
    await expect(menu).toBeVisible();
    await edit.click();
    const editor = page.locator('#listing-editor');
    await expect(editor.getByRole('heading', { name: 'Редактирование объявления', exact: true }))
      .toBeVisible({ timeout: 15000 });
    await expect(editor.getByText('Загружаем редактор…', { exact: true })).toBeHidden({ timeout: 20000 });
    const deal = editor.locator('[data-listing-section="deal"]').getByRole('combobox', { name: 'Вид сделки', exact: true });
    await expect(deal).toBeVisible({ timeout: 18000 });
    await expect(deal).toHaveValue('sale');
    await expect(editor.getByRole('link', { name: 'Открыть опубликованное объявление', exact: true }))
      .toHaveAttribute('href', `/listings/${listingId}`);
    const chapters = editor.getByRole('navigation', { name: 'Разделы объявления', exact: true });
    for (const chapter of [
      'Сделка и адрес', 'Параметры квартиры', 'Доступная среда',
      'Фото и видео', 'Название и описание', 'Цена и условия',
    ]) await expect(chapters.getByRole('button', { name: new RegExp(`^${chapter}(?:\\s|$)`) })).toBeEnabled();
    const description = chapters.locator('button').filter({ hasText: 'Название и описание' });
    await description.click();
    await expect(description).toHaveAttribute('aria-current', 'step', { timeout: 10000 });
    const descriptionPanel = editor.locator('[data-listing-section="description"]');
    await expect(descriptionPanel).toBeVisible({ timeout: 10000 });
    await expect(descriptionPanel.getByRole('textbox', { name: 'Название', exact: true })).toHaveValue(title);
    await record(current, 'Из меню открыта точная опубликованная квартира. Загружены вид сделки и шесть разделов. «Название и описание» открывает исходное значение.');

    for (const [label, entries] of Object.entries(errors)) assert.deepEqual(entries, [], label);
  } catch (error) {
    const screenshot = `${current}-${width}-failure.png`;
    if (page) await page.screenshot({ path: path.join(directory, 'screenshots', screenshot), fullPage: true }).catch(() => undefined);
    rows.push({ id: current, role: 'agent', width, status: 'failed', screenshot: `screenshots/${screenshot}`,
      documentStatus: status, failure: redact(error.message) });
    if (Object.values(errors).some((entries) => entries.length)) {
      for (const row of rows) row.status = 'failed';
    }
  } finally {
    await context.close();
  }
  return rows.map((row) => ({ ...row, ...errors }));
}

async function main() {
  const [fixturePath, output] = process.argv.slice(2);
  assert.ok(fixturePath && output && playwrightPath && [fixturePath, output, playwrightPath].every(path.isAbsolute));
  assert.equal(process.env.RAUI_LAB_REVISION, revision);
  assert.match(rateContainer, /^raui-rb121-[A-Za-z0-9]{8}-pg$/);
  const fixture = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
  await fs.mkdir(path.join(output, 'screenshots'), { recursive: true });
  const { chromium, expect } = require(playwrightPath);
  const browser = await chromium.launch({ headless: true });
  const report = { revision, origin, environment: 'exact production image on isolated synthetic schema 121',
    browser: browser.version(), widths: viewportWidths, rateBudget: [], rows: [] };
  try {
    for (const width of viewportWidths) {
      const result = await runCommand('bash', [path.join(__dirname, '../editor-rate-budget.sh'), rateContainer], { timeout: 68000 });
      report.rateBudget.push({ width, ...JSON.parse(result.stdout) });
      report.rows.push(...await check(browser, expect, fixture, width, output));
    }
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  const failures = report.rows.filter((row) => row.status !== 'confirmed-clean');
  console.log(JSON.stringify({ complete: report.rows.length - failures.length,
    failures: failures.map(({ id, width }) => ({ id, width })) }));
  assert.equal(report.rows.length, ids.length * viewportWidths.length);
  assert.equal(failures.length, 0);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
