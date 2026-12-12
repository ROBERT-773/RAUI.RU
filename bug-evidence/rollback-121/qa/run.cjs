const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const screens = require('./manifest.json');

const origin = 'http://127.0.0.1:44170';
const fixturePath = process.env.RAUI_QA_FIXTURE;
const output = process.env.RAUI_QA_OUTPUT;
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

async function login(page, account, role) {
  assert.ok(syntheticEmail.test(account.email) && typeof account.password === 'string' && account.password.length);
  await page.goto(origin + '/account', { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: /^(Email|Email или ID|Email, ID или телефон)$/ }).first().fill(account.email);
  const next = page.getByRole('button', { name: 'Продолжить', exact: true }).first();
  if (await next.isVisible()) await next.click();
  await page.getByLabel('Пароль', { exact: true }).fill(account.password);
  const response = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/v1/auth/login' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Войти', exact: true }).first().click();
  assert.ok((await response).ok(), 'Synthetic sign-in rejected');
  const identity = await page.request.get(origin + '/api/v1/auth/me', { maxRedirects: 0 });
  assert.ok(identity.ok(), 'Synthetic account identity unavailable');
  const accountState = await identity.json();
  assert.equal((accountState.user ?? accountState).role, authRoles[role] ?? role);
}

async function clickVisible(locator) {
  const button = locator.first();
  if (!(await button.isVisible())) return false;
  await button.click({ timeout: 2500 });
  return true;
}

async function readJson(page, endpoint) {
  const response = await page.request.get(origin + endpoint, { maxRedirects: 0, timeout: 5000 });
  assert.equal(response.status(), 200, 'Authenticated synthetic read: ' + endpoint.split('/').slice(0, 5).join('/'));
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
    const open = gallery.getByRole('button', { name: 'Открыть фотографию на весь экран', exact: true });
    if (!(await clickVisible(open))) return null;
    return (await page.getByRole('dialog').last().isVisible()) ? 'Фото открывается в полноэкранном просмотре' : null;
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

async function runRole(browser, role, items, fixture, report) {
  const account = fixture.accounts?.[role];
  const authenticated = !['public', 'guest'].includes(role);
  if (authenticated && !account) {
    report.rows.push(...items.map((item) => ({ ...item, plan: plannedCheck(item), status: 'fixture-required', reason: 'нет синтетического аккаунта' })));
    return;
  }
  const context = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Moscow', serviceWorkers: 'block' });
  let diagnostics = null;
  let signingIn = false;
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
        method === 'POST' && (pathsForReadOnlyPost.has(target.pathname) ||
        signingIn && target.pathname === '/api/v1/auth/login')) return route.continue();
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
      const expected = !authenticated && response.status() === 401 && target.pathname === '/api/v1/auth/me';
      diagnostics?.httpErrors.push({ path: target.pathname, status: response.status(), expected });
    }
  });
  try {
    if (authenticated) {
      signingIn = true;
      try { await login(page, account, role); }
      catch {
        report.rows.push(...items.map((item) => ({ ...item, plan: plannedCheck(item), status: 'login-failed', reason: 'синтетический вход или роль не подтверждены' })));
        return;
      } finally { signingIn = false; }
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
      for (const width of widths) {
        sandboxAborted.clear();
        diagnostics = { width, console: [], qaConsole: [], httpErrors: [], blockedExternal: [], blockedWrites: [] };
        const screenshot = [screen.id, width].join('-') + '.png';
        try {
          await page.setViewportSize({ width, height: defaults[width] });
          const response = await page.goto(new URL(route, origin).href, { waitUntil: 'domcontentloaded' });
          diagnostics.httpStatus = response?.status() ?? null;
          await page.locator('main, [role="main"]').first().waitFor({ state: 'visible', timeout: 3500 }).catch(() => undefined);
          await page.getByText('Проверяем доступ к аккаунту…', { exact: true }).waitFor({ state: 'hidden', timeout: 4000 }).catch(() => undefined);
          const actual = new URL(page.url());
          diagnostics.finalPath = actual.pathname;
          const wantedPath = new URL(route, origin).pathname;
          const failedRoute = actual.origin !== origin || actual.pathname !== wantedPath ||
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
          if (diagnostics.httpErrors.some(({ status, expected }) => status >= 500 && !expected))
            diagnostics.status = 'failed';
        } catch (error) {
          diagnostics.status = 'failed';
          diagnostics.error = clean(error.message);
        }
        try {
          if (new URL(page.url()).origin === origin && diagnostics.finalPath) {
            await page.screenshot({ path: path.join(output, 'screenshots', screenshot), animations: 'disabled', timeout: 6000 });
            diagnostics.screenshot = 'screenshots/' + screenshot;
          }
        } catch { diagnostics.screenshot = null; }
        record.widths.push(diagnostics);
        diagnostics = null;
      }
      record.status = record.widths.some(({ status }) => status === 'failed') ? 'failed' :
        missingInBaseline.has(screen.id) ? 'baseline-unavailable' :
        record.widths.every(({ status }) => status === 'observed') ? 'observed' : 'route-only';
      report.rows.push(record);
      await store(report);
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.RAUI_QA_PAUSE_MS ?? 1000)));
    }
  } finally { await context.close(); }
}

async function store(report) {
  report.counts = Object.fromEntries([...new Set(report.rows.map(({ status }) => status))].map((status) =>
    [status, report.rows.filter((row) => row.status === status).length]));
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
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
  const fixture = fixturePath ? JSON.parse(await fs.readFile(fixturePath, 'utf8')) : {};
  const resolveModule = createRequire(path.join(process.cwd(), 'package.json'));
  const { chromium } = resolveModule(process.env.RAUI_QA_PLAYWRIGHT ?? 'playwright');
  await fs.mkdir(path.join(output, 'screenshots'), { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.RAUI_QA_CHROME_CHANNEL ? { channel: process.env.RAUI_QA_CHROME_CHANNEL } : {}),
  });
  const report = { origin, widths, selected: selected.length, totalManifest: screens.length, rows: [] };
  try {
    for (const role of new Set(selected.map((row) => row.role))) {
      await runRole(browser, role, selected.filter((item) => item.role === role), fixture, report);
    }
  } finally {
    await browser.close();
    await store(report);
  }
  assert.equal(report.rows.length, selected.length);
  console.log(JSON.stringify({ totalManifest: report.totalManifest, selected: report.selected, counts: report.counts }));
}

main().catch((error) => {
  console.error(clean(error.message));
  process.exitCode = 1;
});
