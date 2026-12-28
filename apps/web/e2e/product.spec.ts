import {
  test,
  expect,
  type Page,
  type Locator,
  type Response as PlaywrightResponse,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import type { SearchDefinition, SearchMapResult } from '@raui/types/product';
import { openCabinetPersonalMenu } from './cabinet-menu';
import { continueWithIdentifier, readFixturePassword } from './sign-in';
test.beforeEach(() => {
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
});
async function enterPassword(page: Page, email: string) {
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(readFixturePassword());
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
}
async function login(page: Page) {
  await page.goto('/account');
  await enterPassword(page, 'buyer@e2e.test');
  await expect(
    page.getByRole('heading', { name: 'Кабинет покупателя', exact: true }),
  ).toBeVisible();
  const identity = await page.request.get('/api/v1/auth/me');
  expect(identity.status()).toBe(200);
  expect(await identity.json()).toMatchObject({
    email: 'buyer@e2e.test',
    role: 'buyer',
    display_name: 'Тестовый пользователь',
  });
}

type Bounds = [number, number, number, number];
type SavedRow = { id: string; name: string; definition: unknown };
// Published listings from earlier browser projects share this test index.
// Use the original seed district when a scenario needs a specific listing.
const fixtureSearch =
  '/search?' +
  new URLSearchParams({
    definition: JSON.stringify({
      regionCode: 'moscow',
      locality: 'Москва',
      district: 'Центр',
      category: 'apartment',
      dealType: 'sale',
      limit: 20,
    } satisfies SearchDefinition),
    mode: 'list',
  });
const centerX = (b: Bounds) => (b[0] + b[2]) / 2;
const width = (b: Bounds) => b[2] - b[0];
function currentBounds(page: Page): Bounds {
  return JSON.parse(new URL(page.url()).searchParams.get('definition')!).bounds;
}
function endpoint(response: PlaywrightResponse, method: string, path: string) {
  return (
    response.request().method() === method &&
    new URL(response.url()).pathname === path
  );
}
async function openDisclosure(page: Page, name: string) {
  const summary = page
    .locator('summary')
    .and(page.getByText(name, { exact: true }));
  if (
    !(await summary.evaluate(
      (node) => (node.parentElement as HTMLDetailsElement).open,
    ))
  )
    await summary.click();
  return summary.locator('..');
}
async function openSearchFromHome(page: Page) {
  // The catalog link moves to quick search when there are no national offers.
  // The recent listings feed has a separate link to a regional search.
  const link = page
    .getByRole('region', { name: 'Объявления по России', exact: true })
    .or(page.getByRole('navigation', { name: 'Что обычно ищут', exact: true }))
    .getByRole('link', { name: 'Все объявления', exact: true });
  await expect(link).toHaveAttribute('href', '/sitemap#listings');
  await link.click();
  await expect(page).toHaveURL('/sitemap#listings');
  await expect(
    page.locator('section#listings').getByRole('heading', {
      name: 'Все объявления',
      exact: true,
    }),
  ).toBeVisible();
  const search = page
    .getByRole('navigation', { name: 'Разделы РАУИ', exact: true })
    .getByRole('link', { name: 'Все объявления', exact: true });
  await expect(search).toHaveAttribute('href', '/search');
  const results = page.waitForResponse((response) =>
    endpoint(response, 'POST', '/api/v1/search'),
  );
  await search.click();
  await expect(page).toHaveURL((url) => url.pathname === '/search');
  expect((await results).status()).toBe(201);
}
function personalTab(menu: Locator, name: string) {
  return menu
    .getByRole('button', { name, exact: true })
    .or(menu.getByRole('link', { name, exact: true }));
}
async function logout(page: Page) {
  const menu = await openCabinetPersonalMenu(page);
  await menu.getByRole('button', { name: 'Выйти', exact: true }).click();
}
async function applyMaxPrice(page: Page, max: number) {
  const filter = await openDisclosure(page, 'Цена');
  await filter.getByLabel('Цена до', { exact: true }).fill(String(max));
  const filtered = page.waitForResponse(
    (response) =>
      endpoint(response, 'POST', '/api/v1/search') &&
      response.request().postDataJSON().price?.max === max,
  );
  await filter.getByRole('button', { name: 'Применить', exact: true }).click();
  expect((await filtered).status()).toBe(201);
  await expect
    .poll(
      () =>
        JSON.parse(new URL(page.url()).searchParams.get('definition') ?? '{}')
          .price?.max,
    )
    .toBe(max);
}
test('same-route navigation and history restore a saved search URL without reloading the document', async ({
  page,
}) => {
  const definition: SearchDefinition = {
    category: 'apartment',
    dealType: 'sale',
    locality: 'Москва',
    price: { max: 15000000 },
    attributes: { rooms: { min: 2, max: 2 }, area: { min: 40, max: 90 } },
    sort: 'price_asc',
    limit: 20,
  };
  const savedUrl =
    '/search?' +
    new URLSearchParams({
      definition: JSON.stringify(definition),
      mode: 'list',
    });
  await page.goto(savedUrl);
  await expect(
    page.getByRole('heading', { name: 'Квартира 2 комнаты' }),
  ).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { raui48Document: string }).raui48Document =
      'same-document';
  });
  // A real Next Link keeps the /search route mounted while its parameters change.
  const clear = page.waitForResponse(
    (response) =>
      endpoint(response, 'POST', '/api/v1/search') &&
      JSON.stringify(response.request().postDataJSON()) ===
        JSON.stringify({ limit: 20, regionCode: 'moscow' }),
  );
  const mapSearch = /\/search\?mode=map$/;
  await page.getByRole('link', { name: 'Поиск на карте', exact: true }).click();
  expect((await clear).status()).toBe(201);
  await expect(page).toHaveURL(mapSearch);
  await expect(page.getByLabel('Цена до', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Комнат от', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Площадь до, м²', { exact: true })).toHaveValue(
    '',
  );
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toBeVisible();
  const restored = page.waitForResponse(
    (response) =>
      endpoint(response, 'POST', '/api/v1/search') &&
      JSON.stringify(response.request().postDataJSON()) ===
        JSON.stringify(definition),
  );
  await page.goBack();
  expect((await restored).status()).toBe(201);
  await expect(page.getByLabel('Комнат от', { exact: true })).toHaveValue('2');
  await expect(page.getByLabel('Комнат до', { exact: true })).toHaveValue('2');
  await expect(page.getByLabel('Площадь от, м²', { exact: true })).toHaveValue(
    '40',
  );
  await expect(page.getByLabel('Площадь до, м²', { exact: true })).toHaveValue(
    '90',
  );
  await expect(
    page.getByRole('combobox', { name: 'Сортировка', exact: true }),
  ).toHaveValue('price_asc');
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as { raui48Document: string }).raui48Document,
    ),
  ).toBe('same-document');
  await page.goForward();
  await expect(page).toHaveURL(mapSearch);
  await expect(page.getByLabel('Комнат до', { exact: true })).toHaveValue('');
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toBeVisible();
});
test('bounded and maximum-only room/area ranges survive submit and intentional edits in URL and API', async ({
  page,
}) => {
  for (const attributes of [
    { rooms: { min: 2, max: 3 }, area: { min: 40, max: 60 } },
    { rooms: { max: 3 }, area: { max: 60 } },
  ]) {
    await page.goto(
      '/search?' +
        new URLSearchParams({
          definition: JSON.stringify({ attributes, limit: 20 }),
        }),
    );
    await expect(
      page.getByRole('button', { name: 'Сохранить поиск', exact: true }),
    ).toBeEnabled();
    await expect(page.getByLabel('Комнат до', { exact: true })).toHaveValue(
      '3',
    );
    await expect(
      page.getByLabel('Площадь до, м²', { exact: true }),
    ).toHaveValue('60');
    const submitted = page.waitForResponse(
      (response) =>
        endpoint(response, 'POST', '/api/v1/search') &&
        response.request().postDataJSON().sort === 'relevance',
    );
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    const response = await submitted;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON().attributes).toEqual(attributes);
    await expect
      .poll(
        () =>
          JSON.parse(new URL(page.url()).searchParams.get('definition')!)
            .attributes,
      )
      .toEqual(attributes);
  }
  await openDisclosure(page, 'Комнаты');
  await page.getByLabel('Комнат от', { exact: true }).fill('0');
  await openDisclosure(page, 'Ещё фильтры · всего выбрано (2)');
  await page.getByLabel('Площадь до, м²', { exact: true }).fill('');
  const changed = page.waitForResponse(
    (response) =>
      endpoint(response, 'POST', '/api/v1/search') &&
      response.request().postDataJSON().attributes?.rooms?.min === 0,
  );
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  const response = await changed;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON().attributes).toEqual({
    rooms: { min: 0, max: 3 },
  });
  await expect
    .poll(
      () =>
        JSON.parse(new URL(page.url()).searchParams.get('definition')!)
          .attributes,
    )
    .toEqual({ rooms: { min: 0, max: 3 } });
});
async function moveMap(
  page: Page,
  action: () => Promise<void>,
  accept: (bounds: Bounds) => boolean,
) {
  const pending = page.waitForResponse((response) => {
    if (!endpoint(response, 'POST', '/api/v1/search/map')) return false;
    const candidate = response.request().postDataJSON()?.bounds;
    return (
      Array.isArray(candidate) &&
      candidate.length === 4 &&
      accept(candidate as Bounds)
    );
  });
  await action();
  expect((await pending).status()).toBe(201);
  await expect.poll(() => accept(currentBounds(page))).toBe(true);
  await expect(
    page.getByRole('button', { name: 'Сохранить поиск', exact: true }),
  ).toBeEnabled();
}
function savedResponse(response: PlaywrightResponse, after?: string) {
  return (
    endpoint(response, 'GET', '/api/v1/account/saved-searches') &&
    new URL(response.url()).searchParams.get('after') === (after ?? null)
  );
}
async function savedArticle(page: Page, id: string): Promise<Locator | null> {
  await page.goto('/account');
  await expect(
    page.getByRole('heading', { name: 'Кабинет покупателя', exact: true }),
  ).toBeVisible();
  const personal = await openCabinetPersonalMenu(page);
  let pending = page.waitForResponse((response) => savedResponse(response));
  await personalTab(personal, 'Сохранённые поиски').click();
  const entries: SavedRow[] = [];
  for (let count = 0; count < 100; count++) {
    const response = await pending;
    expect(response.status()).toBe(200);
    const data = (await response.json()) as {
      items: SavedRow[];
      cursor: string | null;
    };
    entries.push(...data.items);
    const articles = page
      .getByRole('region', { name: 'Сохранённые поиски', exact: true })
      .getByRole('article');
    await expect(articles).toHaveCount(entries.length);
    const index = entries.findIndex((entry) => entry.id === id);
    if (index >= 0) return articles.nth(index);
    if (!data.cursor) return null;
    const after = data.cursor;
    pending = page.waitForResponse((response) =>
      savedResponse(response, after),
    );
    await page
      .getByRole('button', { name: 'Показать ещё', exact: true })
      .click();
  }
  throw new Error('Saved-search fixture pagination did not terminate');
}

test('search → filter → detail → favorite and comparison', async ({ page }) => {
  await login(page);
  await page.goto('/');
  await openSearchFromHome(page);
  await page.goto(fixtureSearch);
  await expect(
    page.getByRole('heading', { name: 'Квартира 2 комнаты' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toBeVisible();
  await applyMaxPrice(page, 15000000);
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\/search\?definition=/);
  await page.reload();
  await expect(page.getByLabel('Цена до', { exact: true })).toHaveValue(
    '15000000',
  );
  await expect(
    page.getByRole('heading', { name: 'Квартира 2 комнаты' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toHaveCount(0);
  const detailLink = page.getByRole('link', {
    name: 'Квартира 2 комнаты',
    exact: true,
  });
  const detailUrl = new URL(
    (await detailLink.getAttribute('href'))!,
    page.url(),
  );
  const listingId = detailUrl.pathname.split('/').at(-1)!;
  // The account is shared across browser projects. Wait for its saved state.
  const listingMarks = page.waitForResponse(
    (response) =>
      endpoint(response, 'GET', '/api/v1/account/listing-marks') &&
      new URL(response.url()).searchParams
        .get('ids')
        ?.split(',')
        .includes(listingId) === true,
  );
  await detailLink.click();
  await expect(page).toHaveURL(/\/listings\//, { timeout: 10000 });
  const title = page.getByRole('heading', {
    name: 'Квартира 2 комнаты',
    level: 1,
    exact: true,
  });
  await expect(title).toBeVisible();
  const summary = title.locator('..');
  const removeFavorite = summary.getByRole('button', {
    name: 'Убрать из избранного',
    exact: true,
  });
  const marksResponse = await listingMarks;
  expect(marksResponse.status()).toBe(200);
  const marks = (await marksResponse.json()) as {
    id: string;
    favorite: boolean;
  }[];
  if (marks.some((mark) => mark.id === listingId && mark.favorite)) {
    await removeFavorite.click();
    await expect(
      summary.getByRole('status').filter({ hasText: 'Удалено из избранного' }),
    ).toBeVisible();
  }
  await summary
    .getByRole('button', { name: 'Добавить в избранное', exact: true })
    .click();
  await expect(
    summary.getByRole('status').filter({ hasText: 'Добавлено в избранное' }),
  ).toBeVisible();
  const actions = summary.getByRole('button', {
    name: 'Действия',
    exact: true,
  });
  const compare = summary.getByRole('button', {
    name: 'Сравнить',
    exact: true,
  });
  if (!(await compare.isVisible()) && (await actions.isVisible()))
    await actions.click();
  await compare.click();
  await expect(
    summary.getByRole('status').filter({ hasText: 'Добавлено в сравнение' }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Открыть аккаунт', exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Квартира 2 комнаты', exact: true }),
  ).toBeVisible();
  const personal = await openCabinetPersonalMenu(page);
  await personalTab(personal, 'Сравнение').click();
  await expect(
    page.getByRole('table', { name: 'Сравнение объектов' }),
  ).toBeVisible();
});
test('map viewport, zoom and keyboard selection synchronize the list', async ({
  page,
}) => {
  const definition: SearchDefinition = {
    q: 'Квартира',
    bounds: [37.4, 55.6, 37.9, 56],
    limit: 20,
  };
  const query = new URLSearchParams({
    definition: JSON.stringify(definition),
  });
  await page.goto(`/search?${query}`);
  const initialMarkers = page.waitForResponse((response) =>
    endpoint(response, 'POST', '/api/v1/search/map'),
  );
  await page.getByRole('button', { name: 'Карта', exact: true }).click();
  const response = await initialMarkers;
  expect(response.status()).toBe(201);
  const { markers } = (await response.json()) as SearchMapResult;
  const markerCounts = markers.map(({ count }) => count).sort((a, b) => a - b);
  expect(
    markerCounts.reduce((total, count) => total + count, 0),
  ).toBeGreaterThanOrEqual(2);
  const map = page.locator('.leaflet-map'),
    marker = map.locator('.price-marker[data-count="1"]').first(),
    save = page.getByRole('button', { name: 'Сохранить поиск', exact: true });
  await expect(map).toBeVisible();
  await expect(marker).toBeVisible();
  await expect(save).toBeEnabled();
  await expect
    .poll(() =>
      page
        .locator('.price-marker')
        .evaluateAll((nodes) =>
          nodes
            .map((node) => Number(node.getAttribute('data-count')))
            .sort((a, b) => a - b),
        ),
    )
    .toEqual(markerCounts);
  const pending = page.waitForResponse((response) =>
    endpoint(response, 'POST', '/api/v1/search/selection'),
  );
  await marker.focus();
  await expect(marker).toBeFocused();
  await marker.press('Enter');
  const selection = await pending;
  expect(selection.status()).toBe(201);
  const requested = selection.request().postDataJSON() as { ids: string[] };
  expect(requested.ids.length).toBeGreaterThan(0);
  const selected = (await selection.json()) as { items: { id: string }[] };
  const ids = selected.items.map((item) => item.id).sort();
  expect(ids).toEqual([...requested.ids].sort());
  await expect
    .poll(() =>
      page
        .locator('.cards h2 a')
        .evaluateAll((nodes) =>
          nodes
            .map((node) =>
              new URL((node as HTMLAnchorElement).href).pathname.slice(
                '/listings/'.length,
              ),
            )
            .sort(),
        ),
    )
    .toEqual(ids);
  await page
    .getByRole('button', { name: 'Показать все в области', exact: true })
    .click();
  await expect(save).toBeEnabled();
  const original = currentBounds(page);
  await moveMap(
    page,
    async () => {
      await map.focus();
      await map.press('ArrowRight');
    },
    (bounds) => centerX(bounds) > centerX(original) + 0.000001,
  );
  const panned = currentBounds(page);
  await moveMap(
    page,
    async () => {
      await map.focus();
      await map.press('ArrowLeft');
    },
    (bounds) => centerX(bounds) < centerX(panned) - 0.000001,
  );
  const beforeZoom = currentBounds(page);
  await moveMap(
    page,
    () =>
      page
        .getByRole('button', { name: 'Приблизить', exact: true })
        .press('Enter'),
    (bounds) => width(bounds) < width(beforeZoom) * 0.9,
  );
  const zoomed = currentBounds(page);
  await moveMap(
    page,
    () =>
      page
        .getByRole('button', { name: 'Отдалить', exact: true })
        .press('Enter'),
    (bounds) => width(bounds) > width(zoomed) * 1.5,
  );
  await page.screenshot({
    path: '../../.cache/map-' + test.info().project.name + '.png',
  });
  await page.getByRole('button', { name: 'Список', exact: true }).click();
  for (const name of ['Квартира 2 комнаты', 'Квартира 3 комнаты'])
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
});
test('saved search create, rename, reopen and delete persist', async ({
  page,
}, info) => {
  await login(page);
  await page.goto('/search');
  await applyMaxPrice(page, 15000000);
  await expect(
    page.getByRole('heading', { name: 'Квартира 2 комнаты' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toHaveCount(0);
  const pending = page.waitForResponse((response) =>
    endpoint(response, 'POST', '/api/v1/account/saved-searches'),
  );
  await page
    .getByRole('button', { name: 'Сохранить поиск', exact: true })
    .click();
  const create = await pending;
  expect(create.status()).toBe(201);
  const created = (await create.json()) as SavedRow;
  const article = await savedArticle(page, created.id);
  expect(article).not.toBeNull();
  await expect(
    article!.getByText('Цена: до 15\u00a0000\u00a0000 ₽', { exact: false }),
  ).toBeVisible();
  const name = `RC ${info.project.name} ${created.id}`;
  await article!.getByLabel('Название', { exact: true }).fill(name);
  const path = '/api/v1/account/saved-searches/' + created.id;
  const renamePending = page.waitForResponse((response) =>
    endpoint(response, 'PATCH', path),
  );
  const refresh = page.waitForResponse((response) => savedResponse(response));
  await article!
    .getByRole('button', { name: 'Переименовать', exact: true })
    .click();
  const rename = await renamePending;
  expect(rename.status()).toBe(200);
  expect(await rename.json()).toMatchObject({
    id: created.id,
    name,
    definition: created.definition,
  });
  expect((await refresh).status()).toBe(200);
  const persisted = await savedArticle(page, created.id);
  expect(persisted).not.toBeNull();
  await expect(
    persisted!.getByRole('heading', { name, exact: true }),
  ).toBeVisible();
  await persisted!
    .getByRole('link', { name: 'Открыть поиск', exact: true })
    .click();
  await expect(page.getByLabel('Цена до', { exact: true })).toHaveValue(
    '15000000',
  );
  await expect(
    page.getByRole('heading', { name: 'Квартира 2 комнаты' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Квартира 3 комнаты' }),
  ).toHaveCount(0);
  const deleting = await savedArticle(page, created.id);
  expect(deleting).not.toBeNull();
  const removePending = page.waitForResponse((response) =>
    endpoint(response, 'DELETE', path),
  );
  const removeRefresh = page.waitForResponse((response) =>
    savedResponse(response),
  );
  await deleting!
    .getByRole('button', { name: 'Удалить поиск', exact: true })
    .click();
  const removed = await removePending;
  expect(removed.status()).toBe(200);
  expect(await removed.json()).toEqual({ ok: true });
  expect((await removeRefresh).status()).toBe(200);
  expect(await savedArticle(page, created.id)).toBeNull();
});
async function sendInquiry(page: Page, text: string) {
  await page.goto(fixtureSearch);
  await page
    .getByRole('link', { name: 'Квартира 2 комнаты', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Написать автору', exact: true })
    .click();
  const inquiry = page.getByRole('dialog', { name: 'Написать автору' });
  await inquiry.getByLabel('Сообщение продавцу', { exact: true }).fill(text);
  await inquiry
    .getByRole('button', { name: 'Отправить сообщение', exact: true })
    .click();
  await expect(
    page.getByText('Сообщение отправлено. Переписка доступна в аккаунте.', {
      exact: true,
    }),
  ).toBeVisible();
}

test('inquiry and account messages', async ({ page }, testInfo) => {
  const text = 'Можно посмотреть квартиру? ' + testInfo.project.name;
  await login(page);
  await sendInquiry(page, text);
  await page.goto('/account');
  const personal = await openCabinetPersonalMenu(page);
  const chat = personal.getByRole('button', { name: 'Чат', exact: true });
  const useChatDrawer = await chat.isVisible();
  const messages = useChatDrawer
    ? page.getByRole('dialog', { name: 'Чат', exact: true })
    : page;
  if (useChatDrawer) await chat.click();
  else await personalTab(personal, 'Сообщения').click();
  await expect(messages.getByText(text, { exact: true })).toBeVisible();
  await messages
    .getByRole('button', { name: 'Открыть переписку', exact: true })
    .click();
  await expect(
    messages
      .getByRole('region', { name: 'Переписка', exact: true })
      .getByText(text, { exact: false }),
  ).toBeVisible();
});
for (const delayed of [false, true]) {
  test(`Account private messages cannot cross identities${delayed ? ' even with a late response' : ''}`, async ({
    page,
  }, info) => {
    const text = `RC private ${delayed} ${info.project.name}`;
    if (delayed)
      await page.addInitScript(() => {
        const state = window as unknown as { rcMessagesRead: number };
        state.rcMessagesRead = 0;
        const nativeFetch = window.fetch.bind(window);
        window.fetch = async (...args) => {
          const response = await nativeFetch(...args);
          if (String(args[0]).includes('/messages')) {
            const json = response.json.bind(response);
            response.json = async () => {
              const value: unknown = await json();
              state.rcMessagesRead++;
              return value;
            };
          }
          return response;
        };
      });
    await login(page);
    await sendInquiry(page, text);
    await page.goto('/account');
    const personal = await openCabinetPersonalMenu(page);
    const threadsResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/v1/account/threads'),
    );
    if (
      await personal
        .getByRole('button', { name: 'Чат', exact: true })
        .isVisible()
    ) {
      // The mobile shortcut opens a separate inbox in a drawer.
      // Mount the full inbox before testing an identity change without navigation.
      await page.goto('/account?tab=messages');
    } else await personalTab(personal, 'Сообщения').click();
    const { items } = (await (await threadsResponse).json()) as {
      items: { id: string }[];
    };
    expect(items).toHaveLength(1);
    const messagesPath = `/api/v1/account/threads/${items[0]!.id}/messages`;
    let release: (() => void) | undefined;
    let delivered: Promise<void> | undefined;
    if (delayed) {
      let prepared!: () => void, finished!: () => void;
      const ready = new Promise<void>((done) => {
        prepared = done;
      });
      delivered = new Promise<void>((done) => {
        finished = done;
      });
      const resume = new Promise<void>((done) => {
        release = done;
      });
      await page.route('**' + messagesPath, async (route) => {
        const actual = await route.fetch();
        expect(actual.status()).toBe(200);
        const payload = (await actual.json()) as { items: { body: string }[] };
        expect(payload.items.some((item) => item.body === text)).toBe(true);
        prepared();
        await resume;
        await route.fulfill({ response: actual });
        finished();
      });
      await page
        .getByRole('button', { name: 'Открыть переписку', exact: true })
        .click();
      await ready;
    } else {
      await page
        .getByRole('button', { name: 'Открыть переписку', exact: true })
        .click();
      await expect(
        page
          .getByRole('region', { name: 'Переписка', exact: true })
          .getByText(text, { exact: false }),
      ).toBeVisible();
    }
    try {
      await logout(page);
      await expect(
        page.getByRole('dialog', { name: 'Вход или регистрация', exact: true }),
      ).toBeVisible();
      expect((await page.request.get(messagesPath)).status()).toBe(401);
      // Stay in the mounted account component: navigation/reload would hide the regression.
      const signedIn = page.waitForResponse((response) =>
        endpoint(response, 'POST', '/api/v1/auth/login'),
      );
      await enterPassword(page, 'outsider@e2e.test');
      expect((await signedIn).status()).toBe(201);
      const profile = await page.request.get('/api/v1/auth/me');
      expect(profile.status()).toBe(200);
      expect(await profile.json()).toMatchObject({
        email: 'outsider@e2e.test',
        role: 'buyer',
      });
      await expect(page).toHaveURL(/\/account\?tab=messages$/);
      await expect(
        page.getByRole('heading', {
          name: 'Сообщения',
          exact: true,
          level: 1,
        }),
      ).toBeVisible();
      release?.();
      if (delivered) {
        await delivered;
        await page.waitForFunction(
          () =>
            (window as unknown as { rcMessagesRead: number }).rcMessagesRead >
            0,
        );
        await page.evaluate(
          () =>
            new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        );
      }
      await expect(page.getByText(text, { exact: false })).toHaveCount(0);
      await expect(
        page.getByText('Напишите продавцу на странице объявления.'),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: 'Переписка' })).toHaveCount(
        0,
      );
      // Participant denial deliberately hides thread existence (existing API contract).
      const denied = await page.request.get(messagesPath);
      expect(denied.status()).toBe(404);
      expect(await denied.text()).not.toContain(text);
    } finally {
      release?.();
      await page.unroute('**' + messagesPath);
    }
  });
}

test('accessibility and responsive search baseline', async ({ page }) => {
  await page.goto('/search');
  await expect(
    page.getByRole('status', { name: 'Количество объявлений' }),
  ).toBeVisible();
  await expect(page.locator('a[href^="/listings/"]').first()).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'К содержимому' })).toBeFocused();
});

test('listing SEO metadata and unavailable pages are safe', async ({
  page,
}) => {
  await page.goto(fixtureSearch);
  await page
    .getByRole('link', { name: 'Квартира 2 комнаты', exact: true })
    .click();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp('/listings/'),
  );
  const structured = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ??
      '{}',
  );
  expect(structured['@type']).toBe('RealEstateListing');
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute('href');
  const sitemap = await page.request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('application/xml');
  const partitions = await page.evaluate(
    (xml) => {
      const document = new DOMParser().parseFromString(xml, 'application/xml');
      if (document.querySelector('parsererror'))
        throw new Error('Invalid sitemap XML');
      return Array.from(
        document.querySelectorAll('sitemap > loc'),
        (loc) => loc.textContent!,
      );
    },
    await sitemap.text(),
  );
  expect(partitions.length).toBeGreaterThan(0);
  const listingUrls: string[] = [];
  for (const partition of partitions) {
    const shard = await page.request.get(partition);
    expect(shard.status()).toBe(200);
    expect(shard.headers()['content-type']).toContain('application/xml');
    const urls = await page.evaluate(
      (xml) => {
        const document = new DOMParser().parseFromString(
          xml,
          'application/xml',
        );
        if (document.querySelector('parsererror'))
          throw new Error('Invalid shard XML');
        return Array.from(
          document.querySelectorAll('url > loc'),
          (loc) => loc.textContent!,
        );
      },
      await shard.text(),
    );
    expect(urls.length).toBeLessThanOrEqual(50000);
    listingUrls.push(...urls);
  }
  expect(listingUrls).toContain(canonical);
  expect(new Set(listingUrls).size).toBe(listingUrls.length);
  const response = await page.goto(
    '/listings/00000000-0000-4000-8000-000000000000',
  );
  expect(response?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex/,
  );
});

test('HTML uses fresh CSP nonces and protected browser headers', async ({
  page,
}) => {
  const first = await page.goto('/');
  const headers = first?.headers() ?? {};
  const policy = headers['content-security-policy'] ?? '';
  const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(policy).toContain("'strict-dynamic'");
  expect(
    policy.split(';').find((value) => value.trim().startsWith('script-src')),
  ).not.toMatch(/unsafe-inline|unsafe-eval/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  const inlineNonces = await page
    .locator('script:not([src])')
    .evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLScriptElement).nonce),
    );
  expect(inlineNonces.length).toBeGreaterThan(0);
  expect(inlineNonces.every((value) => value === nonce)).toBe(true);
  const second = await page.reload();
  expect(second?.headers()['content-security-policy']).not.toContain(
    "'nonce-" + nonce + "'",
  );
  await openSearchFromHome(page);
});

test('Cookie session survives a fresh tab without CSRF storage and permits search and logout', async ({
  page,
  context,
}) => {
  await login(page);
  const restored = await context.newPage();
  try {
    const searchResponse = restored.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/search'),
    );
    await restored.goto('/search');
    expect(
      await restored.evaluate(() => sessionStorage.getItem('raui_csrf')),
    ).toBeNull();
    expect((await searchResponse).status()).toBe(201);
    await restored.goto('/account');
    await expect(
      restored.getByRole('heading', {
        name: 'Кабинет покупателя',
        exact: true,
      }),
    ).toBeVisible();
    const logoutResponse = restored.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/logout'),
    );
    await logout(restored);
    expect((await logoutResponse).status()).toBe(201);
    await expect(
      restored.getByRole('dialog', {
        name: 'Вход или регистрация',
        exact: true,
      }),
    ).toBeVisible();
    expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  } finally {
    await restored.close();
  }
});

test('Password recovery preserves anonymous responses and removes invalid reset fragments', async ({
  page,
}) => {
  await page.goto('/account');
  await page.getByRole('link', { name: 'Забыли пароль?' }).click();
  await expect(page).toHaveURL(/\/account\/forgot-password$/);
  await expect(
    page.getByRole('heading', { name: 'Восстановить доступ', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      'Отправка кодов и писем для восстановления временно недоступна.',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  const origin = new URL(page.url()).origin;
  const requests = await Promise.all(
    ['buyer@e2e.test', 'unknown@e2e.test'].map((email) =>
      page.request.post('/api/v1/auth/password-reset', {
        headers: { Origin: origin },
        data: { email },
      }),
    ),
  );
  for (const response of requests) {
    expect(response.status()).toBe(201);
    expect(await response.json()).toEqual({ accepted: true });
  }
  await page.goto('/account/reset-password#token=invalid');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Ссылка недействительна' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/account\/reset-password$/);
  await expect(
    page.getByRole('button', { name: 'Сохранить пароль' }),
  ).toHaveCount(0);
});
