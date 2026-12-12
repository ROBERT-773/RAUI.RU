const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const [fixture, output] = process.argv.slice(2);
const secondary = process.argv.includes('--secondary');
assert.ok(path.isAbsolute(fixture) && path.isAbsolute(output));
const source = path.resolve(__dirname, '../../rollback-121/qa/run.cjs');
assert.equal(process.env.RAUI_LAB_REVISION, 'a1fc75f8f22d05e542c5181f35f13d9547b20ebd');
const ids = ['owner-published-editor', 'agency-cancelDelete', 'agency-cancel-delete-selection'];
for (const role of ['owner', 'agent']) {
  for (const section of ['deal', 'property', 'accessibility', 'photos', 'description', 'price']) {
    ids.push(`${role}-published-editor-${section}`);
  }
}
for (const state of ['active', 'attention', 'drafts', 'paused', 'archive', 'actions', 'selection']) {
  ids.push(`owner-inventory-${state}`);
}
if (secondary) {
  ids.splice(0, ids.length, 'agent-published-editor', 'agent-inventory-actions', 'agent-inventory-selection');
}
assert.equal(ids.length, secondary ? 3 : 22);
assert.equal(ids.filter((id) => require(path.join(path.dirname(source), 'manifest.json')).some((row) => row.id === id)).length, ids.length);

let runner = fs.readFileSync(source, 'utf8').replace(/\r\n/g, '\n');
const replace = (before, after) => {
  assert.ok(runner.includes(before) && runner.indexOf(before) === runner.lastIndexOf(before), before);
  runner = runner.replace(before, after);
};
replace('const selected = screens.filter(({ role }) => !roles.size || roles.has(role));',
  `const selected = screens.filter(({ id }) => new Set(${JSON.stringify(ids)}).has(id));`);
replace('const pathUse = new Map();', 'missingInBaseline.clear();\nconst pathUse = new Map();');
replace("  'owner-inventory-active': '/account/listings?status=published',", `  'owner-inventory-active': '/account/listings?status=published',
  'owner-inventory-attention': '/account/listings?status=needs_action',
  'owner-inventory-actions': '/account/listings?status=published',
  'owner-inventory-selection': '/account/listings?status=published',
  'agent-inventory-actions': '/account/listings?status=published',
  'agent-inventory-selection': '/account/listings?status=published',
  'agency-cancelDelete': '/account/listings?status=published',
  'agency-cancel-delete-selection': '/account/listings?status=published',`);
replace('published-editor-(deal|property|photos|description|price)$', 'published-editor-(deal|property|accessibility|photos|description|price)$');
replace("  '/api/v1/admin/search', '/api/v1/admin/directory',", "  '/api/v1/admin/search', '/api/v1/admin/directory', '/api/v1/geo/travel-time/stations',");
replace('            diagnostics.state = !failedRoute', `            if (!failedRoute) {
              if (screen.id.includes('published-editor')) {
                await page.getByRole('heading', { name: 'Редактирование объявления', exact: true })
                  .waitFor({ state: 'visible', timeout: 12000 });
              } else {
                await page.getByRole('heading', { name: 'Список объявлений', exact: true })
                  .waitFor({ state: 'visible', timeout: 12000 });
                if (screen.id.startsWith('agency-cancel')) {
                  await page.getByRole('checkbox', { name: /^Выбрать: / }).filter({ visible: true }).nth(1)
                    .waitFor({ state: 'visible', timeout: 9000 });
                }
              }
            }
            diagnostics.state = !failedRoute`);
replace("    return (await section.isVisible()) ? 'Секция редактора видна' : null;", `    if (!(await section.isVisible())) return null;
    if (editor === 'photos' && !(await section.locator('img').count())) return null;
    return 'Секция редактора с данными тестовой квартиры видна';`);
replace("    return /^Удалить выбранные объявления \\(2\\)\\?/.test(message ?? '') && await boxes.nth(1).isChecked()\n      ? 'Подтверждение для двух объектов отменено' : null;", `    const intact = await Promise.all(fixture.listings.agency.published.map((id) => readJson(page, '/api/v1/listings/' + id)));
    return /^Удалить выбранные объявления \\(2\\)\\?/.test(message ?? '') && await boxes.nth(0).isChecked() && await boxes.nth(1).isChecked()
      && intact.length === 2 && intact.every((item) => item?.status === 'published')
      ? 'Диалог для двух объектов отменён, обе записи подтверждены чтением' : null;`);

const adapted = path.join(path.dirname(source), 'critical-39.generated.cjs');
try {
  fs.writeFileSync(adapted, runner, { flag: 'wx' });
  const result = spawnSync(process.execPath, [adapted], {
    env: { ...process.env, ROLLBACK_OUTPUT_DIR: '', RAUI_QA_OUTPUT: output, RAUI_QA_FIXTURE: fixture,
      RAUI_QA_WIDTHS: '1440,768,375', RAUI_QA_PAUSE_MS: '21000' },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0);
  const report = JSON.parse(fs.readFileSync(path.join(output, 'report.json'), 'utf8'));
  const complete = report.rows.filter((row) => row.widths.length === 3 && row.widths.every((item) => {
    const outcome = item.retry ?? item;
    return outcome.status === 'observed' && outcome.console.length === 0 && outcome.blockedWrites.length === 0
      && outcome.httpErrors.every((entry) => entry.expected) && fs.existsSync(path.join(output, outcome.screenshot ?? 'missing'));
  }));
  console.log(JSON.stringify({ complete: complete.map((row) => row.id), unconfirmed: ids.filter((id) => !complete.some((row) => row.id === id)) }));
  assert.equal(report.rows.length, ids.length);
  assert.equal(complete.length, ids.length);
} finally {
  if (fs.existsSync(adapted)) fs.unlinkSync(adapted);
}
