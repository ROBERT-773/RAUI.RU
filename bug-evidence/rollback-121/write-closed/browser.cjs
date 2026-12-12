const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { chromium } = require(process.env.RAUI_QA_PLAYWRIGHT);

async function main() {
  const browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP raui.ru 127.0.0.1, MAP www.raui.ru 127.0.0.1, EXCLUDE localhost'],
  });
  const examples = [
    { host: 'raui.ru', path: '/account/listings', width: 1440, height: 900 },
    { host: 'www.raui.ru', path: '/account/listings', width: 375, height: 812 },
  ];
  const reports = [];
  try {
    for (const { host, path, width, height } of examples) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return url.hostname === host && url.port === '44172' && url.protocol === 'http:'
          ? route.continue()
          : route.abort();
      });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const response = await page.goto(`http://${host}:44172${path}`, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 503);
      assert.equal(await response.headerValue('cache-control'), 'no-store');
      assert.equal(await response.headerValue('retry-after'), '120');
      const heading = page.getByRole('heading', { name: 'Сайт временно недоступен' });
      assert.equal(await heading.isVisible(), true);
      const screenshot = `maintenance-${width}.png`;
      await page.screenshot({ path: `${process.env.ROLLBACK_OUTPUT_DIR}/${screenshot}` });
      assert.deepEqual(errors, []);
      reports.push({ host, path, width, status: response.status(), heading: await heading.textContent(), screenshot, pageErrors: errors });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  await writeFile(`${process.env.ROLLBACK_OUTPUT_DIR}/browser-maintenance.json`, JSON.stringify(reports, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
