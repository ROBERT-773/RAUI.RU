import { expect, test, type Locator, type Page } from '@playwright/test';
import type { SearchDefinition } from '@raui/types/product';

async function fixture(page: Page, emptySearch = false) {
  const calls: { path: string; definition: SearchDefinition }[] = [];
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = { items: [] };
    if (path === '/api/v1/search/map' || path === '/api/v1/search') {
      const definition = route.request().postDataJSON() as SearchDefinition;
      calls.push({ path, definition });
      json = path.endsWith('/map')
        ? { markers: [], truncated: false, extent: null }
        : {
            items: [],
            cursor: null,
            facets: {},
            total: definition.polygon ? 2 : 7,
            totalIsEstimate: false,
          };
    } else if (path === '/api/v1/account/saved-searches') {
      calls.push({
        path,
        definition: route.request().postDataJSON()
          .definition as SearchDefinition,
      });
      json = { id: 'test-search' };
    } else if (path.endsWith('/csrf')) {
      await route.fulfill({ status: 401, json: {} });
      return;
    } else if (path.includes('/categories/')) json = [];
    await route.fulfill({ json });
  });
  const definition = {
    limit: 20,
    dealType: 'sale',
    bounds: [37.4, 55.6, 37.9, 56],
  };
  await page.goto(
    '/search?' +
      new URLSearchParams({
        mode: 'map',
        definition: JSON.stringify(emptySearch ? { limit: 20 } : definition),
      }),
    { waitUntil: 'domcontentloaded' },
  );
  await expect(
    page.getByRole('status', { name: 'Количество объявлений' }),
  ).toHaveText('7 объявлений');
  const start = page.getByRole('button', { name: 'Выделить область' });
  await expect(start).toBeEnabled();
  await page.getByLabel('Карта недвижимости').scrollIntoViewIfNeeded();
  return {
    calls,
    start,
    map: page.getByLabel('Карта недвижимости'),
    surface: page.getByRole('group', { name: 'Рисование области' }),
  };
}

async function drawArea(
  page: Page,
  surface: Locator,
  isMobile: boolean,
  browserName: string,
  closed = false,
) {
  const box = (await surface.boundingBox())!;
  const vertices = [
    [0.2, 0.32],
    [0.59, 0.32],
    [0.64, 0.55],
    [0.25, 0.6],
  ];
  if (closed) vertices.push(vertices[0]!);
  const path = vertices.map(([x, y]) => ({
    x: box.x + x! * box.width,
    y: box.y + y! * box.height,
  }));
  if (isMobile && browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [path[0]!],
    });
    for (const point of path.slice(1))
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [point],
      });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await cdp.detach();
  } else if (isMobile) {
    for (const point of path) await page.touchscreen.tap(point.x, point.y);
  } else {
    await page.mouse.move(path[0]!.x, path[0]!.y);
    await page.mouse.down();
    for (const point of path.slice(1))
      await page.mouse.move(point.x, point.y, { steps: 12 });
    await page.mouse.up();
  }
}

test('draw, confirm, navigate and restore a search area without moving the camera', async ({
  page,
  isMobile,
  browserName,
}) => {
  if (browserName === 'webkit') test.setTimeout(45_000);
  const { calls, start, map, surface } = await fixture(page);
  const original = await map.elementHandle();
  const pane = map.locator('.leaflet-map-pane');
  const pose = await pane.getAttribute('style');
  const count = calls.length;
  const originalUrl = page.url();
  await start.click();
  await expect(start).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Применить область', exact: true }),
  ).toBeDisabled();
  await drawArea(page, surface, isMobile, browserName);
  await expect(surface.locator('polygon')).toBeVisible();
  expect(page.url()).toBe(originalUrl);
  expect(calls).toHaveLength(count);
  expect(await pane.getAttribute('style')).toBe(pose);
  await page
    .getByRole('button', { name: 'Применить область', exact: true })
    .click();
  await expect(
    page.getByRole('status', { name: 'Количество объявлений' }),
  ).toHaveText('2 объявления');
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  expect(await pane.getAttribute('style')).toBe(pose);
  const applied = JSON.parse(
    new URL(page.url()).searchParams.get('definition')!,
  ) as SearchDefinition;
  expect(applied.polygon!.length).toBeGreaterThanOrEqual(4);
  expect(applied.polygon!.length).toBeLessThanOrEqual(100);
  expect(applied.polygon![0]).toEqual(applied.polygon!.at(-1));
  expect(
    calls
      .filter((c) => c.definition.polygon)
      .map((c) => c.path)
      .sort(),
  ).toEqual(['/api/v1/search', '/api/v1/search/map']);
  await start.click();
  await surface.click({ position: { x: 100, y: 120 } });
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  expect(calls).toHaveLength(count + 2);
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  const beforePan = calls.length;
  await page.getByRole('button', { name: 'На восток' }).press('Enter');
  await expect.poll(() => calls.length).toBe(beforePan + 1);
  expect(calls.at(-1)?.path).toBe('/api/v1/search/map');
  expect(calls.at(-1)?.definition).toMatchObject({ polygon: applied.polygon });
  expect(calls.at(-1)?.definition.bounds).toBeDefined();
  await page.getByRole('button', { name: 'Сохранить поиск' }).click();
  await expect
    .poll(() => calls.at(-1)?.path)
    .toBe('/api/v1/account/saved-searches');
  expect(calls.at(-1)?.definition).toMatchObject({
    polygon: applied.polygon,
    dealType: 'sale',
  });
  expect(calls.at(-1)?.definition.bounds).toBeUndefined();
  await page.getByRole('button', { name: 'Список', exact: true }).click();
  await expect(map).toHaveCount(0);
  await expect(
    page.getByRole('status', { name: 'Количество объявлений' }),
  ).toHaveText('2 объявления');
  await page.getByRole('button', { name: 'Карта', exact: true }).click();
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  expect(
    calls
      .filter((c) => c.path === '/api/v1/search' && c.definition.polygon)
      .every((c) => !c.definition.bounds),
  ).toBe(true);
  const areaUrl = page.url();
  await page.goto('/search?mode=list', { waitUntil: 'domcontentloaded' });
  await expect(map).toHaveCount(0);
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(areaUrl);
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  await page
    .getByRole('button', { name: 'Сбросить область', exact: true })
    .click();
  await expect(
    page.getByRole('status', { name: 'Количество объявлений' }),
  ).toHaveText('7 объявлений');
  await expect(map.locator('path.search-area-polygon')).toHaveCount(0);
});

test('closing a freehand stroke applies the area directly', async ({
  page,
  isMobile,
  browserName,
}) => {
  test.skip(isMobile && browserName !== 'chromium', 'Touch drag needs CDP');
  const { calls, start, map, surface } = await fixture(page);
  const count = calls.length;
  await start.click();
  await expect(surface).toBeFocused();
  await drawArea(page, surface, isMobile, browserName, true);
  await expect(surface).toHaveCount(0);
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  await expect.poll(() => calls.length).toBe(count + 2);
  expect(calls.slice(count).every(({ definition }) => definition.polygon)).toBe(
    true,
  );
});

test('keyboard pan preserves the map and a draft can be drawn with vertices or canceled', async ({
  page,
}) => {
  const { calls, start, map, surface } = await fixture(page);
  const original = await map.elementHandle();
  const count = calls.length;
  await map.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => calls.length).toBe(count + 2);
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  const pose = await map.locator('.leaflet-map-pane').getAttribute('style');
  await start.click();
  await surface.press('Enter');
  await surface.press('Shift+ArrowRight');
  await surface.press('Enter');
  await surface.press('Shift+ArrowDown');
  await surface.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Применить область', exact: true }),
  ).toBeEnabled();
  await surface.press('Escape');
  await expect(start).toBeFocused();
  expect(calls).toHaveLength(count + 2);
  expect(await map.locator('.leaflet-map-pane').getAttribute('style')).toBe(
    pose,
  );
  await start.click();
  for (const [x, y] of [
    [90, 100],
    [165, 145],
    [100, 200],
  ]) {
    await surface.click({ position: { x: x!, y: y! } });
  }
  await page
    .getByRole('button', { name: 'Применить область', exact: true })
    .click();
  await expect(map.locator('path.search-area-polygon')).toBeVisible();
  await expect.poll(() => calls.length).toBe(count + 4);
});

test('the ruler adds and removes points without changing the area or running another search', async ({
  page,
}) => {
  const { calls } = await fixture(page);
  const originalUrl = page.url(),
    before = calls.length;
  const start = page.getByRole('button', { name: 'Линейка', exact: true });
  await start.click();
  const surface = page.getByRole('group', { name: 'Измерение расстояния' });
  await expect(surface).toBeFocused();
  await surface.press('Enter');
  await surface.press('Shift+ArrowRight');
  await surface.press('Enter');
  const two = await page.locator('output').innerText();
  expect(two).toMatch(/Общая длина: [\d\s,]+ (?:м|км) · Точек: 2/);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.height, height: size.width });
  await expect(page.locator('output')).toHaveText(two);
  const box = (await surface.boundingBox())!;
  await surface.click({
    position: { x: box.width * 0.4, y: box.height * 0.35 },
  });
  await expect(page.locator('output')).toContainText('Точек: 3');
  expect((await page.locator('output').innerText()).split(' · ')[0]).not.toBe(
    two.split(' · ')[0],
  );
  await page.getByRole('button', { name: 'Убрать последнюю точку' }).click();
  await expect(page.locator('output')).toHaveText(two);
  await page.getByRole('button', { name: 'Очистить линейку' }).click();
  await expect(page.locator('output')).toHaveText(
    'Общая длина: 0 м · Точек: 0',
  );
  await surface.press('Escape');
  await expect(start).toBeFocused();
  expect(page.url()).toBe(originalUrl);
  expect(calls).toHaveLength(before);
});

test('the first pan keeps the map in place when the geography filter appears', async ({
  page,
}) => {
  const { map, calls } = await fixture(page, true);
  const count = calls.length;
  const before = (await map.boundingBox())!;
  const x = before.x + before.width * 0.45;
  const y = before.y + before.height * 0.4;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 12, { steps: 15 });
  await page.mouse.up();
  await expect(
    page.getByRole('button', { name: 'Снять фильтр «Область на карте»' }),
  ).toBeAttached();
  await expect.poll(() => calls.length).toBe(count + 2);
  const after = (await map.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
});
