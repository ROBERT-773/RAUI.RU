const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const screens = require('./manifest.json');

const origin = 'http://127.0.0.1:44170';
const fixturePath = process.env.RAUI_QA_FIXTURE;
const output = process.env.RAUI_QA_OUTPUT;
const budgetHelper = path.resolve(__dirname, '../engine/await-api-budget.sh');
const runCommand = promisify(execFile);
const widths = (process.env.RAUI_QA_WIDTHS ?? '1440').split(',').map(Number);
const roles = new Set((process.env.RAUI_QA_ROLES ?? '').split(',').filter(Boolean));
const selected = screens.filter(({ role }) => !roles.size || roles.has(role));
const missingInBaseline = new Map([
  ['PUB-SALE-APARTMENT', '715fbfe поддерживает прежний точный фильтр apartment, в нём нет группы categoryGroup=apartments_for_sale'],
  ['owner-published-editor-accessibility', 'в редакторе 715fbfe отсутствует отдельная секция доступности'],
  ['agent-published-editor-accessibility', 'в редакторе 715fbfe отсутствует отдельная секция доступности'],
]);
const pathUse = new Map();
for (const { role, route } of screens) {
  const key = role + ' ' + new URL(route, origin).pathname;
  pathUse.set(key, (pathUse.get(key) ?? 0) + 1);
}
const defaults = { 1440: 950, 768: 900, 375: 825 };
const uuid = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;
const authRoles = { staff: 'admin' };
const syntheticEmail = /@(?:e2e|example|fixture|rollback)\.test$/i;
const QA_WRITE_LOGIN = '/api/v1/auth/login';
const QA_READ_IDENTITY = '/api/v1/auth/me';
const publicSessionProbes = new Set([QA_READ_IDENTITY, '/api/v1/auth/csrf', '/api/v1/account/listing-marks']);
const knownRoles = new Set(['admin', 'buyer', 'agency', 'developer', 'owner', 'agent']);
const roleByUser = (body) => (body?.user ?? body)?.role;
const pathsForReadOnlyPost = new Set([
  '/api/v1/search', '/api/v1/search/map', '/api/v1/search/map-area', '/api/v1/auth/csrf',
  '/api/v1/admin/search', '/api/v1/admin/directory',
]);
const routeOverrides = {
  'staff-reviews': '/admin/moderation#professional-reviews',
  'staff-review-appeals': '/admin/moderation#professional-review-appeals',
  'owner-inventory-active': '/account/listings?status=published',
  'agent-inventory-active': '/account/listings?status=published',
  'owner-inventory-drafts': '/account/listings?status=draft',
  'agent-inventory-drafts': '/account/listings?status=draft',
  'owner-inventory-paused': '/account/listings?status=paused',
  'agent-inventory-paused': '/account/listings?status=paused',
  'owner-inventory-archive': '/account/listings?status=archived',
  'agent-inventory-archive': '/account/listings?status=archived',
  'owner-submission-resume': '/account/listings?status=draft',
  'agent-submission-resume': '/account/listings?status=draft',
};
const individual = {
  'PUB-LISTING-SALE': ['owner', 'published'],
  'PUB-LISTING-RENT': ['public', 'rent'],
  'PUB-LISTING-ROOM': ['public', 'room'],
  'PUB-LISTING-COUNTRY': ['public', 'country'],
  'PUB-LISTING-LAND': ['public', 'land'],
  'PUB-LISTING-NEW_BUILD': ['public', 'newBuild'],
  'PUB-LISTING-OFFICE': ['public', 'office'],
  'PUB-LISTING-PARKING': ['public', 'parking'],
};
const exactUuid = new RegExp('^' + uuid.source + '$', 'i');
const readOnlyChecks = new Set([
  'guest-registration', 'guest-recovery', 'guest-reset', 'guest-verify-email',
  'support-start', 'support-write', 'support-status-no-link', 'buyer-save-search',
  'agency-profile-about', 'PUB-PROFILE-AGENT', 'PUB-PROFILE-AGENCY',
]);

function routeFor(screen, fixture) {
  const { id, role } = screen;
  const override = fixture.routes?.[id];
  if (override != null) {
    assert.ok(typeof override === 'string' && override.startsWith('/') && new URL(override, origin).origin === origin);
    return override;
  }
  if (id === 'support-status') return null;
  if (id === 'PUB-PROFILE-AGENT' && typeof fixture.profile === 'string' && exactUuid.test(fixture.profile)) {
    return screen.route.replace(uuid, fixture.profile);
  }
  const base = routeOverrides[id] ?? screen.route;
  if (!uuid.test(base)) return base;
  const listingKey = individual[id] ??
    (id.includes('published-') ? [role, 'published'] : id.includes('submission-') ? [role, 'draft'] : null);
  const replacement = listingKey ? fixture.listings?.[listingKey[0]]?.[listingKey[1]] : null;
  return typeof replacement === 'string' && exactUuid.test(replacement)
    ? base.replace(uuid, replacement)
    : null;
}

function clean(value) {
  return String(value).replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]+/g, '[email]')
    .replace(/https?:\/\/[^\s"'<>]+/g, (text) => {
      try { return new URL(text).pathname; }
      catch { return '[url]'; }
    }).slice(0, 320);
}

function plannedCheck({ id, role, route }) {
  if (missingInBaseline.has(id)) return 'baseline-unavailable';
  if (/^(PUB-HOME|PUB-SEARCH|PUB-LISTING-SALE)$/.test(id) ||
      /(?:drawer-|quick-)(search|chat|support)$|personal-tools$|inventory-(actions|selection|active|drafts|attention|paused|archive)$|published-editor-(deal|property|photos|description|price)$/.test(id) ||
      ['owner-support', 'agent-support', 'agency-cancelDelete', 'agency-cancel-delete-selection', 'support-start', 'support-status'].includes(id) ||
      /submission-(resume|description|price|preview)$/.test(id)) {
    return 'interaction';
  }
  if (role === 'public' || readOnlyChecks.has(id) || /staff-(reviews|review-appeals)|guest-|support-|published-object|published-editor$|submission-kind|submission-photos|agency-company|developer-company|inventory-quality|(?:^|-)home$|(?:^|-)personal-|buyer-|feed$|quality$/.test(id) ||
      pathUse.get(role + ' ' + new URL(route, origin).pathname) === 1) return 'content';
  return 'route-only';
}

function retryAfterMs(value, now = Date.now()) {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.min(60_000, Math.max(1000, ms)) : null;
}

function createPacer(interval) {
  let nextStart = 0;
  return {
    async waitForSlot() {
      await delay(Math.max(0, nextStart - Date.now()));
      nextStart = Date.now() + interval;
    },
    afterThrottle(entries) {
      const retries = entries.filter(({ status }) => status === 429);
      if (!retries.length) return null;
      const waitMs = Math.max(...retries.map(({ retryAfter }) => retryAfter ?? 60_000));
      nextStart = Math.max(nextStart, Date.now() + waitMs);
      return waitMs;
    },
  };
}

async function awaitApiBudget(summary) {
  if (!summary.enabled) return null;
  const unavailable = { status: 'unavailable', requests: null, waitedSeconds: 0, secondsToReset: null };
  summary.checks++;
  try {
    const { stdout } = await runCommand('bash', [budgetHelper], { timeout: 75_000, maxBuffer: 4096 });
    const result = JSON.parse(stdout);
    const { status, requests, waitedSeconds, secondsToReset } = result;
    if (!['ready', 'waited'].includes(status) || !Number.isInteger(requests) || requests < 0 ||
        !Number.isFinite(waitedSeconds) || waitedSeconds < 0 || waitedSeconds > 61 ||
        !(secondsToReset === null || Number.isFinite(secondsToReset) && secondsToReset >= 0 && secondsToReset <= 61))
      throw new Error('Invalid rate budget reply');
    if (status === 'waited') summary.waits++;
    summary.waitedSeconds += waitedSeconds;
    return { status, requests, waitedSeconds, secondsToReset };
  } catch {
    if (++summary.unavailable === 1) console.warn('Read-only rollback rate budget unavailable. Browser pacing remains active.');
    return unavailable;
  }
}

async function login(context, account, role, pacer) {
  const result = { method: 'browser-context-bff', expectedRole: authRoles[role] ?? role, requests: [] };
  if (typeof account.email !== 'string' || !syntheticEmail.test(account.email) ||
      typeof account.password !== 'string' || !account.password.length) {
    return { ...result, failure: 'non-synthetic-or-missing-credentials' };
  }
  async function send(method, endpoint, data) {
    await pacer.waitForSlot();
    const entry = { method, path: endpoint, status: null, at: new Date().toISOString() };
    result.requests.push(entry);
    const response = await context.request.fetch(origin + endpoint, {
      method, data, headers: { origin, referer: origin + '/account' }, maxRedirects: 0, timeout: 12_000,
    }).catch(() => null);
    if (!response) return null;
    entry.status = response.status();
    if (entry.status === 429) entry.retryAfter = retryAfterMs(response.headers()['retry-after']);
    const body = await response.json().catch(() => null);
    if (knownRoles.has(roleByUser(body))) entry.role = roleByUser(body);
    else if (response.ok()) entry.unsupportedRole = roleByUser(body) != null;
    if (!response.ok()) {
      entry.errorCode = (typeof body?.code === 'string' && /^[A-Z][A-Z_]{1,39}$/.test(body.code))
        ? body.code : `HTTP_${entry.status}`;
    }
    return entry;
  }
  const signedIn = await send('POST', QA_WRITE_LOGIN, { email: account.email, password: account.password, transport: 'cookie' });
  const waitOnLogin = pacer.afterThrottle(result.requests);
  if (waitOnLogin) result.backoffMs = waitOnLogin;
  if (!signedIn) return { ...result, failure: 'login-transport' };
  if (signedIn.status !== 201) return { ...result, failure: 'login-rejected' };
  const cookies = await context.cookies(origin);
  result.sessionCookie = cookies.some(({ name }) => name === 'raui_session');
  if (!result.sessionCookie) return { ...result, failure: 'session-cookie-missing' };
  let identity = await send('GET', QA_READ_IDENTITY);
  if (identity?.status === 429) {
    result.backoffMs = pacer.afterThrottle([identity]);
    identity = await send('GET', QA_READ_IDENTITY);
    if (identity?.status === 429) {
      pacer.afterThrottle([identity]);
      return { ...result, failure: 'identity-rate-limited' };
    }
  }
  if (!identity) return { ...result, failure: 'identity-transport' };
  if (identity.status !== 200) return { ...result, failure: 'identity-rejected' };
  if (identity.role !== result.expectedRole) return { ...result, failure: 'identity-role-mismatch' };
  return result;
}

async function clickVisible(locator) {
  const button = locator.first();
  if (!(await button.isVisible())) return false;
  await button.click({ timeout: 2500 });
  return true;
}

async function readJson(page, endpoint) {
  const response = await page.request.get(origin + endpoint, { maxRedirects: 0, timeout: 5000 });
  const status = response.status();
  if (status !== 200) {
    const error = new Error('Authenticated synthetic read gave HTTP ' + status);
    error.http = { method: 'GET', path: new URL(endpoint, origin).pathname, status, expected: false,
      at: new Date().toISOString(), retryAfter: status === 429 ? retryAfterMs(response.headers()['retry-after']) : undefined };
    throw error;
  }
  return response.json();
}

async function reopenDraft(page, fixture, role) {
  const id = fixture.listings?.[role]?.draft;
  if (typeof id !== 'string' || !exactUuid.test(id)) return null;
  const before = await readJson(page, '/api/v1/listings/' + id);
  assert.equal(before.id, id);
  assert.equal(before.status, 'draft');
  assert.ok(typeof before.title === 'string' && before.title.length > 0);
  const options = { name: 'Продолжить: ' + before.title, exact: true };
  const control = page.getByRole('button', options).or(page.getByRole('link', options)).first();
  await control.waitFor({ state: 'visible', timeout: 5000 });
  await control.click({ timeout: 5000 });
  const editor = page.locator('#listing-editor');
  await editor.waitFor({ state: 'visible', timeout: 7000 });
  await editor.getByRole('heading', { name: before.title, exact: true }).first()
    .waitFor({ state: 'visible', timeout: 5000 });
  const after = await readJson(page, '/api/v1/listings/' + id);
  assert.deepEqual(
    { id: after.id, status: after.status, title: after.title, price: after.price, version: after.version },
    { id: before.id, status: before.status, title: before.title, price: before.price, version: before.version },
  );
  const own = await readJson(page, '/api/v1/listings');
  assert.ok(Array.isArray(own));
  assert.deepEqual(own.filter(({ title }) => title === before.title).map(({ id, status }) => ({ id, status })),
    [{ id, status: 'draft' }]);
  return 'Кнопка «Продолжить» открыла тот же ID, цена и версия сохранены, в списке один черновик';
}

async function observeDraftStep(page, fixture, role, step) {
  const id = fixture.listings?.[role]?.draft;
  if (typeof id !== 'string' || !exactUuid.test(id)) return null;
  const saved = await readJson(page, '/api/v1/listings/' + id);
  assert.equal(saved.id, id);
  assert.equal(saved.status, 'draft');
  const checklist = page.getByRole('navigation', { name: 'Разделы объявления', exact: true }).first();
  const names = { description: /Описание/i, price: /Цена и условия/, preview: /Предпросмотр и отправка/ };
  const control = checklist.getByRole('button', { name: names[step] }).first();
  if (!(await control.isVisible())) {
    const collapsed = checklist.locator('button[aria-expanded="false"]').first();
    await clickVisible(collapsed);
  }
  if (!(await control.isVisible()) || await control.isDisabled()) return null;
  const editor = page.locator('#listing-editor');
  if (step === 'description') {
    await control.click();
    const description = editor.getByRole('textbox', { name: /Описание/ }).first();
    return await description.isVisible() && await description.inputValue() === saved.description
      ? 'Раздел описания показывает сохранённое значение черновика' : null;
  }
  if (step === 'price') {
    await control.click();
    const price = editor.locator('input[name="price"]').first();
    return await price.isVisible() && Number((await price.inputValue()).replaceAll(/\s/g, '')) === Number(saved.price)
      ? 'Раздел цены показывает сохранённое значение черновика' : null;
  }
  const media = await readJson(page, '/api/v1/media/listing/' + id);
  const ready = Array.isArray(media) && media.filter(({ kind, state }) => kind === 'photo' && state === 'ready').length;
  if (!ready || ready < 5) return null;
  await control.click();
  const preview = page.getByRole('region', { name: 'Сохранённые данные объявления', exact: true });
  const name = preview.getByText(saved.title, { exact: true }).first();
  const visible = await name.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
  return visible && await preview.getByRole('img', { name: 'Фото в предпросмотре', exact: true }).count() >= 5
    ? 'В предпросмотре видны название и пять фотографий черновика. Отправки не было'
    : null;
}

async function observeState(page, { id, role, title }, targetRoute, fixture) {
  const heading = (name) => page.getByRole('heading', { name, exact: true }).first();
  const button = (name) => page.getByRole('button', { name: name, exact: true });
  if (id.endsWith('submission-resume')) return reopenDraft(page, fixture, role);
  const draftStep = id.match(/submission-(description|price|preview)$/)?.[1];
  if (draftStep) return observeDraftStep(page, fixture, role, draftStep);
  if (id === 'support-start') {
    const summary = page.locator('main details > summary').first();
    if (!(await summary.isVisible())) return null;
    const details = summary.locator('..');
    if (!(await details.evaluate((node) => node.open))) await summary.click();
    return await details.evaluate((node) => node.open) ? 'Ответ справки раскрывается' : null;
  }
  if (id === 'support-write') {
    const submit = button('Отправить обращение').first();
    const message = page.getByRole('textbox', { name: 'Сообщение', exact: true }).first();
    return await message.isVisible() && await submit.isVisible() && await submit.isDisabled()
      ? 'Форма обращения видна и блокирует отправку без сообщения' : null;
  }
  if (id === 'support-status-no-link') {
    return await page.getByText(/Обращение не найдено/).first().isVisible()
      ? 'Без личной ссылки показано предусмотренное сообщение' : null;
  }
  if (id === 'support-status') {
    const reply = page.getByRole('heading', { name: 'Ответ поддержки', exact: true }).first();
    await reply.waitFor({ state: 'visible', timeout: 5000 });
    const restored = page.getByText('Синтетическое обращение для проверки статуса после отката.', { exact: true }).first();
    await restored.waitFor({ state: 'visible', timeout: 3000 });
    const check = button('Проверить ответ').first();
    if (!(await check.isVisible())) {
      const answer = page.getByText('Проверка отката: обращение обработано.', { exact: true }).first();
      return await answer.isVisible() ? 'Показаны текст обращения и сохранённый ответ поддержки' : null;
    }
    const response = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/v1/support/tickets/status' && response.request().method() === 'POST');
    await check.click();
    assert.equal((await response).status(), 200);
    await reply.waitFor({ state: 'visible', timeout: 5000 });
    return 'Обращение открывается по синтетической ссылке и повторно читается';
  }
  if (id === 'guest-registration') {
    const submit = button('Создать и войти').first();
    if (!(await submit.isVisible())) return null;
    const invalid = await page.locator('input[required], select[required]').evaluateAll((fields) =>
      fields.some((field) => field.getClientRects().length > 0 && !field.validity.valid));
    return (invalid || await submit.isDisabled()) ? 'В форме регистрации видны обязательные поля' : null;
  }
  if (id === 'guest-recovery') {
    const back = page.getByRole('link', { name: 'Вернуться ко входу', exact: true }).first();
    if (!(await back.isVisible())) return null;
    const href = await back.getAttribute('href');
    return href && new URL(href, origin).href === origin + '/account' ? 'Показана ссылка для возврата ко входу' : null;
  }
  if (id === 'buyer-save-search') {
    const save = page.getByRole('button', { name: /Сохранить поиск/ }).first();
    return await save.isVisible() ? 'Кнопка сохранения поиска видна, сохранение не выполнялось' : null;
  }
  if (id === 'agency-profile-about') {
    const field = page.getByRole('textbox', { name: /О компании/ }).first();
    return await field.isVisible() ? 'Поле описания компании открывается для чтения' : null;
  }
  if (id === 'PUB-PROFILE-AGENT' && typeof fixture.profile === 'string' && exactUuid.test(fixture.profile) &&
      [fixture.certificates?.public, fixture.certificates?.private].every((id) => typeof id === 'string' && exactUuid.test(id))) {
    const certificates = page.getByRole('region', { name: 'Дипломы и сертификаты', exact: true });
    const base = '/api/v1/search/professionals/' + fixture.profile + '/certificates/';
    const available = certificates.locator('a[href="' + base + fixture.certificates.public + '"]');
    const restricted = page.locator('a[href="' + base + fixture.certificates.private + '"]');
    return await available.isVisible() && await restricted.count() === 0
      ? 'Публичный сертификат виден, закрытого сертификата в карточке нет' : null;
  }
  if (id.endsWith('submission-photos')) {
    const editor = page.locator('#listing-editor');
    const photo = editor.getByLabel('Добавить фотографию', { exact: true }).first();
    return await editor.isVisible() && await photo.count() > 0 ? 'У сохранённого черновика есть поле добавления фото' : null;
  }
  if (id === 'PUB-HOME') {
    const rent = page.getByRole('radio', { name: 'Снять надолго', exact: true }).first();
    if (!(await rent.count())) return null;
    await rent.locator('..').click({ timeout: 2500 });
    return await rent.isChecked() ? 'Переключение главного поиска на долгосрочную аренду' : null;
  }
  if (id === 'PUB-SEARCH') {
    const control = page.getByRole('button', { name: /^(Ещё |Все )?фильтры(?:\s*\d+)?$/i }).first();
    if (!(await clickVisible(control))) return null;
    return ((await control.getAttribute('aria-expanded')) === 'true' ||
      await page.getByRole('dialog').last().isVisible() ||
      await page.getByRole('button', { name: /^Применить/ }).first().isVisible())
      ? 'Дополнительные фильтры открываются' : null;
  }
  if (id === 'PUB-LISTING-SALE') {
    const gallery = page.getByRole('region', { name: 'Фотографии', exact: true });
    const viewer = gallery.getByRole('dialog', { name: 'Просмотр фотографий', exact: true });
    assert.ok(!(await viewer.isVisible()), 'Photo viewer was already visible before the open action');
    const open = gallery.getByRole('button', { name: 'Открыть фотографию на весь экран', exact: true }).first();
    if (!(await clickVisible(open))) return null;
    await viewer.waitFor({ state: 'visible', timeout: 2500 });
    return 'Фото открывается в полноэкранном просмотре';
  }
  if (id === 'staff-reviews' || id === 'staff-review-appeals') {
    const locator = page.locator(id === 'staff-reviews' ? '#professional-reviews' : '#professional-review-appeals');
    return (await locator.isVisible()) ? 'Нужный раздел очереди виден' : null;
  }
  if (id.endsWith('personal-tools')) {
    return (await clickVisible(page.locator('summary').filter({ hasText: 'Личное и настройки' })))
      ? 'Раздел раскрывается' : null;
  }
  const drawer = id.match(/(?:drawer-|quick-)(search|chat|support)$/)?.[1] ??
    (['owner-support', 'agent-support'].includes(id) ? 'support' : null);
  if (drawer) {
    const names = { search: 'Поиск недвижимости', chat: 'Чат', support: 'Служба поддержки' };
    const name = names[drawer];
    const control = button(drawer === 'chat' ? 'Открыть чат' : name);
    if (!(await control.first().isVisible())) {
      await clickVisible(page.locator('summary').filter({ hasText: 'Личное и настройки' }));
    }
    if (!(await clickVisible(control))) return null;
    const dialog = page.getByRole('dialog', { name }).first();
    const opened = await dialog.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false);
    return (opened || await heading(name).isVisible()) ? 'Панель открывается' : null;
  }
  const editor = id.match(/published-editor-(deal|property|accessibility|photos|description|price)$/)?.[1];
  if (editor) {
    const names = {
      deal: 'Сделка и адрес', property: 'Параметры квартиры', accessibility: 'Доступная среда',
      photos: 'Фото и видео', description: 'Название и описание', price: 'Цена и условия',
    };
    const section = page.locator(`[data-listing-section="${editor}"]`).first();
    if (!(await section.isVisible())) await clickVisible(button(names[editor]));
    return (await section.isVisible()) ? 'Секция редактора видна' : null;
  }
  if (id.endsWith('inventory-actions')) {
    const trigger = page.getByRole('button', { name: /^Действия: / });
    if (!(await clickVisible(trigger))) return null;
    return (await page.getByRole('dialog', { name: /^Действия: / }).first().isVisible()) ? 'Меню действий открывается' : null;
  }
  if (id.endsWith('inventory-selection') || id === 'agency-cancel-delete-selection' || id === 'agency-cancelDelete') {
    const boxes = page.getByRole('checkbox', { name: /^Выбрать: / }).filter({ visible: true });
    const needed = id.startsWith('agency-') ? 2 : 1;
    if (await boxes.count() < needed) return null;
    for (let i = 0; i < needed; i++) await boxes.nth(i).check({ timeout: 2500 });
    const count = page.getByText('Выбрано ' + needed, { exact: true }).first();
    if (!(await count.isVisible())) return null;
    if (id !== 'agency-cancelDelete') return 'Панель показывает выбранные строки';
    const remove = button('Удалить').last();
    if (!(await remove.isVisible())) return null;
    let message;
    const cancelDialog = async (dialog) => {
      if (dialog.type() === 'confirm') message = dialog.message();
      await dialog.dismiss();
    };
    page.once('dialog', cancelDialog);
    try { await remove.click({ timeout: 2500 }); }
    finally { page.removeListener('dialog', cancelDialog); }
    return /^Удалить выбранные объявления \(2\)\?/.test(message ?? '') && await boxes.nth(1).isChecked()
      ? 'Подтверждение для двух объектов отменено' : null;
  }
  const option = id.match(/inventory-(active|drafts|attention|paused|archive)$/)?.[1];
  if (option) {
    const labels = {
      active: 'Активные', drafts: 'Черновики', attention: 'Ждут действий', paused: 'Снятые', archive: 'Архив',
    };
    const name = new RegExp('^' + labels[option] + '(?:\\s|$)');
    const link = page.getByRole('link', { name }).first();
    const control = (await link.isVisible()) ? link : page.getByRole('button', { name }).first();
    if (!(await clickVisible(control))) return null;
    const selected = (await control.getAttribute('aria-current')) ?? (await control.getAttribute('aria-pressed'));
    return selected && selected !== 'false' ? 'Вкладка списка выбрана' : null;
  }
  if (id.endsWith('submission-kind') && await page.getByText('Тип недвижимости', { exact: true }).first().isVisible()) {
    return 'Поля типа объекта видны';
  }
  if (id === 'guest-login-form' || id === 'guest-login') {
    return (await page.getByRole('textbox', { name: /Email/ }).first().isVisible()) ? 'Форма входа видна' : null;
  }
  if (plannedCheck({ id, role, route: targetRoute }) !== 'content') return null;
  const definition = new URL(targetRoute, origin).searchParams.get('definition');
  if (definition) {
    const { category } = JSON.parse(definition);
    if (category) {
      const field = page.locator('select[name="category"]').first();
      if (await field.count()) return await field.inputValue() === category ? 'Выбран точный тип объекта' : null;
      return null;
    }
  }
  if (id.includes('inventory-quality') || id.endsWith('-quality') || id.endsWith('-feed')) {
    const label = id.endsWith('-feed') ? 'Фид' : 'Качество';
    const link = page.getByRole('link', { name: new RegExp(label, 'i') }).first();
    return (await link.getAttribute('aria-current').catch(() => null)) === 'page' ? 'Выбрана нужная вкладка' : null;
  }
  if (id.endsWith('published-editor')) {
    return (await page.locator('[data-listing-section="deal"]').first().isVisible()) ? 'Форма редактора видна' : null;
  }
  const primary = heading(title);
  if (await primary.isVisible()) return 'Заголовок нужного состояния виден';
  const pathname = new URL(targetRoute, origin).pathname;
  if (pathUse.get(role + ' ' + pathname) === 1 && await page.locator('main h1, main h2').first().isVisible()) {
    return 'На отдельном маршруте виден основной заголовок';
  }
  return null;
}

async function openDocument(page, target) {
  let response = await page.goto(target.href, { waitUntil: 'domcontentloaded' });
  // Fragment navigation may reuse the document and give no HTTP response.
  if (!response && new URL(page.url()).href === target.href)
    response = await page.reload({ waitUntil: 'domcontentloaded' });
  return response;
}

async function runRole(browser, role, items, fixture, report, pacer) {
  const account = fixture.accounts?.[role];
  const authenticated = !['public', 'guest'].includes(role);
  if (authenticated && !account) {
    report.rows.push(...items.map((item) => ({ ...item, plan: plannedCheck(item), status: 'fixture-required', reason: 'нет синтетического аккаунта' })));
    return;
  }
  const context = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', serviceWorkers: 'block' });
  let diagnostics = null;
  let supportReceipt = null;
  const sandboxAborted = new Set();
  await context.route(/^https?:\/\//, (route) => {
    const request = route.request();
    const target = new URL(request.url());
    const method = request.method();
    if (target.origin !== origin) {
      diagnostics?.blockedExternal.push(target.hostname);
      sandboxAborted.add(request.url());
      return route.abort('aborted');
    }
    const headers = request.headers();
    if (headers['next-router-prefetch'] || headers['next-router-segment-prefetch'] ||
        /^\/api\/v1\/analytics\/(events|public-events)$/.test(target.pathname)) {
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && supportReceipt && target.pathname === '/api/v1/support/tickets/status') {
      try {
        const body = request.postDataJSON();
        if (body.receipt === supportReceipt && Object.keys(body).length === 1) return route.continue();
      } catch {}
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(method) ||
        method === 'POST' && pathsForReadOnlyPost.has(target.pathname)) return route.continue();
    diagnostics?.blockedWrites.push({ method, path: target.pathname });
    sandboxAborted.add(request.url());
    return route.abort('aborted');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('console', (m) => {
    if (!diagnostics || !['error', 'warning'].includes(m.type())) return;
    const url = m.location().url;
    const entry = { level: m.type(), message: clean(m.text()) };
    if (url && sandboxAborted.has(url)) diagnostics.qaConsole.push(entry);
    else diagnostics.console.push(entry);
  });
  page.on('pageerror', (error) => diagnostics?.console.push({ level: 'pageerror', message: clean(error.message) }));
  page.on('response', (response) => {
    const target = new URL(response.url());
    if (target.origin === origin && response.status() >= 400) {
      const method = response.request().method();
      const status = response.status();
      const expected = !authenticated && status === 401 && publicSessionProbes.has(target.pathname) &&
        (method === 'GET' || method === 'POST' && target.pathname === '/api/v1/auth/csrf');
      let retryAfter;
      if (status === 429) retryAfter = retryAfterMs(response.headers()['retry-after']);
      diagnostics?.httpErrors.push({ path: target.pathname, method, status, expected, retryAfter, at: new Date().toISOString() });
    }
  });
  try {
    if (authenticated) {
      const auth = await login(context, account, role, pacer);
      report.auth[role] = auth;
      if (auth.failure) {
        report.rows.push(...items.map((item) => ({ ...item, plan: plannedCheck(item), status: 'login-failed', reason: auth.failure })));
        await store(report);
        return;
      }
    }
    for (const screen of items) {
      const route = routeFor(screen, fixture);
      const plan = plannedCheck(screen);
      supportReceipt = null;
      if (!route) {
        report.rows.push({ ...screen, plan, status: 'fixture-required', reason: 'нужен URL для синтетической записи' });
        continue;
      }
      if (screen.id === 'support-status') {
        const address = new URL(route, origin);
        const receipt = address.hash.slice(1);
        if (address.pathname === '/support/status' && exactUuid.test(receipt)) supportReceipt = receipt;
        if (!supportReceipt) {
          report.rows.push({ ...screen, plan, status: 'fixture-required', reason: 'нет синтетического ID обращения' });
          continue;
        }
      }
      const record = { ...screen, plan, route: clean(route).split('?')[0], widths: [] };
      const target = new URL(route, origin);
      for (const width of widths) {
        async function takeAttempt(attempt) {
          await pacer.waitForSlot();
          const rateBudget = await awaitApiBudget(report.rateBudget);
          sandboxAborted.clear();
          diagnostics = {
            width, attempt, rateBudget, startedAt: new Date().toISOString(), console: [], qaConsole: [], httpErrors: [],
            blockedExternal: [], blockedWrites: [],
          };
          const screenshot = `${screen.id}-${width}${attempt > 1 ? '-retry' : ''}.png`;
          try {
            await page.setViewportSize({ width, height: defaults[width] });
            const response = await openDocument(page, target);
            diagnostics.httpStatus = response?.status() ?? null;
            await page.locator('main, [role="main"]').first().waitFor({ state: 'visible', timeout: 3500 }).catch(() => undefined);
            await page.getByText('Проверяем доступ к аккаунту…', { exact: true }).waitFor({ state: 'hidden', timeout: 4000 }).catch(() => undefined);
            const actual = new URL(page.url());
            diagnostics.finalPath = actual.pathname;
            diagnostics.fragmentMatches = !target.hash || actual.hash === target.hash;
            const failedRoute = actual.origin !== origin || actual.pathname !== target.pathname || !diagnostics.fragmentMatches ||
              !diagnostics.httpStatus || diagnostics.httpStatus >= 400;
            diagnostics.state = !failedRoute && !missingInBaseline.has(screen.id) && await observeState(page, screen, route, fixture);
            diagnostics.status = failedRoute ? 'failed' : missingInBaseline.has(screen.id) ? 'baseline-unavailable' :
              diagnostics.state ? 'observed' : 'route-only';
            if (missingInBaseline.has(screen.id)) diagnostics.state = missingInBaseline.get(screen.id);
            const pageShape = await page.evaluate(() => ({
              headings: Array.from(document.querySelectorAll('h1, h2')).filter((el) => el.getClientRects().length > 0).slice(0, 5).map((el) => el.innerText),
              documentWidth: document.documentElement.scrollWidth,
            }));
            diagnostics.headings = pageShape.headings.map(clean);
            diagnostics.documentWidth = pageShape.documentWidth;
            if (screen.id === 'agency-cancelDelete' && diagnostics.blockedWrites.length)
              diagnostics.status = 'failed';
          } catch (error) {
            diagnostics.status = 'failed';
            diagnostics.error = clean(error.message);
            if (error.http) diagnostics.httpErrors.push(error.http);
          }
          try {
            const actual = new URL(page.url());
            if (actual.origin === origin) {
              diagnostics.finalPath ??= actual.pathname;
              await page.screenshot({
                path: path.join(output, 'screenshots', screenshot), animations: 'disabled', timeout: 6000,
                mask: [page.locator('input[type="password"], input[autocomplete="one-time-code"]')],
              });
              diagnostics.screenshot = 'screenshots/' + screenshot;
            }
          } catch (error) {
            diagnostics.screenshot = null;
            diagnostics.screenshotError = clean(error.message);
          }
          if (screen.id === 'PUB-LISTING-SALE') {
            const viewer = page.getByRole('dialog', { name: 'Просмотр фотографий', exact: true });
            try {
              if (await viewer.isVisible()) {
                await viewer.getByRole('button', { name: 'Закрыть', exact: true }).click({ timeout: 2500 });
                await viewer.waitFor({ state: 'hidden', timeout: 2500 });
                diagnostics.galleryClosed = true;
              }
            } catch (error) {
              diagnostics.status = 'failed';
              diagnostics.galleryCloseError = clean(error.message);
            }
          }
          if (diagnostics.httpErrors.some(({ status, expected }) => !expected &&
              (status >= 500 || status === 429 || status === 400 && !missingInBaseline.has(screen.id))) ||
              diagnostics.console.some(({ level, message }) => level === 'pageerror' || /Minified React error #/.test(message)))
            diagnostics.status = 'failed';
          diagnostics.backoffMs = pacer.afterThrottle(diagnostics.httpErrors);
          diagnostics.finishedAt = new Date().toISOString();
          const evidence = diagnostics;
          diagnostics = null;
          return evidence;
        }
        const first = await takeAttempt(1);
        if (first.backoffMs) first.retry = await takeAttempt(2);
        record.widths.push(first);
      }
      record.status = record.widths.some(({ status }) => status === 'failed') ? 'failed' :
        missingInBaseline.has(screen.id) ? 'baseline-unavailable' :
        record.widths.every(({ status }) => status === 'observed') ? 'observed' : 'route-only';
      report.rows.push(record);
      await store(report);
    }
  } finally { await context.close(); }
}

async function store(report) {
  report.counts = Object.fromEntries([...new Set(report.rows.map(({ status }) => status))].map((status) =>
    [status, report.rows.filter((row) => row.status === status).length]));
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}

async function collectRuntimeDiagnostics(report) {
  const directory = process.env.ROLLBACK_OUTPUT_DIR;
  if (!directory) return;
  const capture = spawnSync('bash', [path.resolve(__dirname, '../engine/capture-diagnostics.sh')], {
    stdio: 'ignore', timeout: 30_000,
  });
  const status = await fs.readFile(path.join(directory, 'browser-diagnostics-status.txt'), 'utf8').catch(() => '');
  const sources = status.trim().split('\n').filter(Boolean).map((line) => line.trim());
  const complete = capture.status === 0 && sources.includes('api captured') &&
    sources.includes('web captured') && sources.includes('rate windows captured');
  report.runtimeDiagnostics = { complete, exitCode: capture.status, sources };
  if (!complete) console.warn('Rollback runtime diagnostic capture was incomplete');
}

async function main() {
  if (process.argv.includes('--fixture-plan')) {
    assert.ok(fixturePath && (fixturePath === '-' || path.isAbsolute(fixturePath)), 'Set an absolute RAUI_QA_FIXTURE path or - for stdin');
    const chunks = [];
    if (fixturePath === '-') for await (const chunk of process.stdin) chunks.push(chunk);
    const fixture = JSON.parse(fixturePath === '-' ? Buffer.concat(chunks).toString('utf8') : await fs.readFile(fixturePath, 'utf8'));
    const missingAccounts = [...new Set(selected.map(({ role }) => role))].filter((role) =>
      !['public', 'guest'].includes(role) && !fixture.accounts?.[role]);
    console.log(JSON.stringify({
      totalManifest: screens.length,
      selected: selected.length,
      missingAccounts,
      missingRoutes: selected.filter((item) => !routeFor(item, fixture)).map(({ id }) => id),
      missingDrafts: ['owner', 'agent'].filter((role) => !fixture.listings?.[role]?.draft),
    }));
    return;
  }
  if (process.argv.includes('--plan')) {
    const count = {};
    for (const screen of selected) {
      const key = plannedCheck(screen);
      count[key] = (count[key] ?? 0) + 1;
    }
    console.log(JSON.stringify({ totalManifest: screens.length, selected: selected.length, planned: count }));
    return;
  }
  assert.ok(output && path.isAbsolute(output), 'Set an absolute RAUI_QA_OUTPUT directory');
  assert.ok(selected.length && widths.length && widths.every((width) => Object.hasOwn(defaults, width)));
  const statePause = Number(process.env.RAUI_QA_PAUSE_MS ?? 3000);
  assert.ok(Number.isInteger(statePause) && statePause >= 0, 'RAUI_QA_PAUSE_MS must be a nonnegative integer');
  const attemptInterval = Math.max(1200, Math.ceil(statePause / widths.length));
  const pacer = createPacer(attemptInterval);
  const fixture = fixturePath ? JSON.parse(await fs.readFile(fixturePath, 'utf8')) : {};
  const resolveModule = createRequire(path.join(process.cwd(), 'package.json'));
  const { chromium } = resolveModule(process.env.RAUI_QA_PLAYWRIGHT ?? 'playwright');
  await fs.mkdir(path.join(output, 'screenshots'), { recursive: true });
  const diagnosticDirectory = process.env.ROLLBACK_OUTPUT_DIR;
  if (diagnosticDirectory) {
    assert.ok(path.isAbsolute(diagnosticDirectory), 'ROLLBACK_OUTPUT_DIR must be absolute');
    const utcSecond = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    await fs.writeFile(path.join(diagnosticDirectory, 'browser-start.txt'), utcSecond + '\n');
  }
  const rateBudget = { enabled: !!diagnosticDirectory, checks: 0, waits: 0, unavailable: 0, waitedSeconds: 0 };
  const report = { origin, widths, attemptInterval, rateBudget, selected: selected.length, totalManifest: screens.length, auth: {}, rows: [] };
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.RAUI_QA_CHROME_CHANNEL ? { channel: process.env.RAUI_QA_CHROME_CHANNEL } : {}),
    });
    for (const role of new Set(selected.map((row) => row.role))) {
      await runRole(browser, role, selected.filter((item) => item.role === role), fixture, report, pacer);
    }
  } finally {
    try { await browser?.close(); }
    finally {
      await collectRuntimeDiagnostics(report);
      await store(report);
    }
  }
  assert.equal(report.rows.length, selected.length);
  const authThrottles = Object.values(report.auth).filter(({ backoffMs }) => backoffMs).length;
  console.log(JSON.stringify({ totalManifest: report.totalManifest, selected: report.selected, counts: report.counts, authThrottles }));
  if (authThrottles) process.exitCode = 1;
}

main().catch((error) => {
  console.error(clean(error.message));
  process.exitCode = 1;
});
