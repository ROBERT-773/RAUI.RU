const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const [fixturePath, output] = process.argv.slice(2);
const playwright = process.env.RAUI_QA_PLAYWRIGHT;
assert.ok(path.isAbsolute(fixturePath) && path.isAbsolute(output) && path.isAbsolute(playwright));
const { chromium, expect } = require(playwright);
const origin = 'http://127.0.0.1:44170';
const revision = process.env.RAUI_LAB_REVISION;
assert.equal(revision, 'a1fc75f8f22d05e542c5181f35f13d9547b20ebd');

async function check(browser, fixture, role, width) {
  const { email, password } = fixture.accounts[role];
  assert.equal(email, `rollback-${role}@e2e.test`);
  const listingId = fixture.listings[role].published;
  assert.match(listingId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  const title = `Тестовая квартира отката ${role} published`;
  const publicPath = `/listings/${listingId}`;
  const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 900 }, locale: 'ru-RU' });
  const result = { id: `${role}-published-object`, role, width, listingId, console: [], httpErrors: [], blockedMutations: [] };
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
      if (request.method() === 'POST' && url.pathname === '/api/v1/account/collections/recent' &&
        request.postDataJSON()?.listingId === listingId) return route.continue();
      if (/^\/api\/v1\/analytics\/(events|public-events)$/.test(url.pathname)) return route.fulfill({ status: 204 });
      result.blockedMutations.push({ path: url.pathname, method: request.method() });
      return route.abort();
    });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') result.console.push(message.text());
    });
    page.on('pageerror', (error) => result.console.push(error.message));
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) result.httpErrors.push({ path: url.pathname, status: response.status() });
    });
    const inventory = await page.goto('/account/listings?status=published');
    assert.equal(inventory.status(), 200);
    await page.getByRole('button', { name: title, exact: true }).click();
    const publicLink = page.getByRole('link', { name: 'Открыть опубликованное объявление', exact: true });
    await expect(publicLink).toHaveAttribute('href', publicPath);
    const navigation = page.waitForResponse((response) => new URL(response.url()).pathname === publicPath);
    await publicLink.click();
    result.cardStatus = (await navigation).status();
    assert.equal(result.cardStatus, 200);
    await expect(page).toHaveURL(origin + publicPath);
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Редактировать объявление', exact: true })).toHaveAttribute('href',
      `/account/listings?listing=${listingId}&edit=1#listing-editor`);
    await page.getByRole('region', { name: 'Фотографии', exact: true }).waitFor();
    result.documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(result.documentWidth <= width + 2);
    result.screenshot = `${result.id}-${width}.png`;
    await page.screenshot({ path: path.join(output, result.screenshot), animations: 'disabled', fullPage: true });
    result.finalPath = new URL(page.url()).pathname;
    assert.deepEqual(result.console, []);
    assert.deepEqual(result.httpErrors, []);
    assert.deepEqual(result.blockedMutations, []);
    result.status = 'confirmed-clean';
  } catch (error) {
    result.status = 'failed';
    result.failure = String(error.message).replaceAll(email, '[synthetic-email]').replaceAll(password, '[redacted]');
  } finally {
    await context.close();
  }
  return result;
}

async function main() {
  const fixture = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const report = { revision, origin, environment: 'isolated production image and synthetic 121 schema', browser: browser.version(), rows: [] };
  try {
    for (const role of ['owner', 'agent']) {
      for (const width of [1440, 768, 375]) report.rows.push(await check(browser, fixture, role, width));
    }
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  const failures = report.rows.filter((row) => row.status !== 'confirmed-clean');
  console.log(JSON.stringify({ complete: report.rows.length - failures.length, failures }));
  assert.equal(report.rows.length, 6);
  assert.equal(failures.length, 0);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
