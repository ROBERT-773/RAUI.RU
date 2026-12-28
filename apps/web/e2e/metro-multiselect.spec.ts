import { expect, test, type Locator } from '@playwright/test';
import type { SearchDefinition } from '@raui/types/product';

test('preserves selected metro stations and the walking limit on reload and between list and map', async ({
  page,
  isMobile,
}) => {
  const activate = (control: Locator) =>
    isMobile ? control.tap() : control.click();
  const fixture = [
    { station: 'Сокол', minutes: 5 },
    { station: 'Тверская', minutes: 10 },
    { station: 'Перово', minutes: 7 },
    { station: 'Сокол', minutes: 16 },
  ];
  // The result fixture represents an anonymous visitor. Its session probe
  // must be independent of rate limits and logins in the live E2E suite.
  await page.route(
    (url) =>
      /^\/api\/v1\/(?:auth\/(?:me|csrf)|account\/listing-marks)$/.test(
        url.pathname,
      ),
    (route) => route.fulfill({ status: 204 }),
  );
  // These lookups share the search client's read scheduler. Keep them on the
  // same fixture so a backend Retry-After cannot suppress the search requests.
  await page.route('**/api/v1/regions', (route) =>
    route.fulfill({ json: { items: [{ code: 'moscow', name: 'Москва' }] } }),
  );
  await page.route('**/api/v1/search/region-counts', (route) =>
    route.fulfill({
      json: { items: [{ code: 'moscow', count: fixture.length }] },
    }),
  );
  await page.route('**/api/v1/categories/*/attributes', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/v1/search', async (route) => {
    const definition = route.request().postDataJSON() as SearchDefinition;
    const walk = definition.attributes?.metro_walk_minutes;
    const items = fixture.flatMap(({ station, minutes }, index) => {
      if (
        definition.metroStations &&
        !definition.metroStations.includes(station)
      )
        return [];
      if (
        typeof walk === 'object' &&
        walk.max !== undefined &&
        minutes > walk.max
      )
        return [];
      return [
        {
          id: '12345678-1234-4123-8123-' + String(index + 1).padStart(12, '0'),
          title: 'Тестовый объект ' + (index + 1),
          address: station,
          price: 1000000 + index,
          deal_type: 'sale',
          attributes: { metro: station, metro_walk_minutes: minutes },
          media: [],
        },
      ];
    });
    await route.fulfill({
      json: {
        items,
        total: items.length,
        totalIsEstimate: false,
        facets: {},
        cursor: null,
      },
    });
  });
  await page.route('**/api/v1/search/map', (route) =>
    route.fulfill({
      json: { markers: [], matched: 2, truncated: false, extent: null },
    }),
  );
  await page.goto('/search?region=moscow&deal=sale');
  await expect(page.locator('article.card')).toHaveCount(fixture.length);
  if (isMobile) {
    const filters = page.locator('details.advanced-filters');
    const summary = filters
      .locator(':scope > summary')
      .filter({ hasText: 'Ещё фильтры' });
    await summary.tap();
    await expect(filters).toHaveJSProperty('open', true);
  }
  const metro = page.getByRole('button', { name: 'По метро', exact: true });
  await expect(metro).toBeVisible();
  await activate(metro);
  const dialog = page.getByRole('dialog', { name: 'Поиск по метро' });
  const diagram = dialog.getByRole('group', { name: 'Схема метро Москвы' });
  const selection = dialog.getByRole('group', { name: 'Выбранные станции' });
  await expect(
    dialog.getByRole('searchbox', { name: 'Найти станцию' }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole('button', { name: 'Применить' }),
  ).toBeInViewport();
  await expect(diagram).toBeInViewport({ ratio: 0.95 });
  await dialog
    .getByRole('combobox', { name: 'Линия метро' })
    .selectOption({ label: 'Замоскворецкая' });
  const mapStation = diagram.getByRole('button', {
    name: 'Сокол, Замоскворецкая',
    exact: true,
  });
  const removeSokol = selection.getByRole('button', {
    name: 'Убрать станцию «Сокол»',
  });
  await activate(mapStation);
  await expect(removeSokol).toBeVisible();
  await expect(removeSokol).toHaveCSS(
    'border-inline-start-color',
    'rgb(79, 176, 79)',
  );
  await activate(mapStation);
  await expect(mapStation).toHaveAttribute('aria-pressed', 'false');
  await expect(removeSokol).toHaveCount(0);
  await activate(mapStation);
  await expect(mapStation).toHaveAttribute('aria-pressed', 'true');
  const tverskaya = diagram.getByRole('button', {
    name: 'Тверская, Замоскворецкая',
    exact: true,
  });
  await activate(tverskaya);
  await expect(tverskaya).toHaveAttribute('aria-pressed', 'true');
  await expect(
    selection.getByRole('button', { name: 'Убрать станцию «Тверская»' }),
  ).toBeVisible();
  await removeSokol.click();
  await expect(mapStation).toHaveAttribute('aria-pressed', 'false');
  const searchStation = dialog.getByRole('searchbox', {
    name: 'Найти станцию',
  });
  await searchStation.fill('Сокол');
  await searchStation.press('Enter');
  await expect(mapStation).toHaveAttribute('aria-pressed', 'true');
  await dialog
    .getByRole('spinbutton', { name: 'Пешком до метро, не более (мин)' })
    .fill('12');
  const selectedSearch = page.waitForResponse((response) => {
    const request = response.request();
    if (
      request.method() !== 'POST' ||
      new URL(response.url()).pathname !== '/api/v1/search'
    )
      return false;
    const { metroStations, attributes } =
      request.postDataJSON() as SearchDefinition;
    const walk = attributes?.metro_walk_minutes;
    return (
      metroStations?.length === 2 &&
      metroStations.includes('Сокол') &&
      metroStations.includes('Тверская') &&
      typeof walk === 'object' &&
      walk.max === 12
    );
  });
  await dialog.getByRole('button', { name: 'Применить' }).click();
  expect((await selectedSearch).ok()).toBe(true);
  const chips = page.getByRole('group', { name: 'Применённые фильтры' });
  const sokol = chips.getByRole('button', {
    name: 'Снять фильтр «Метро: Сокол»',
  });
  await expect(sokol).toBeVisible();
  await expect(page.locator('article.card')).toHaveCount(2);
  await expect(
    page.getByRole('link', { name: 'Тестовый объект 1', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Тестовый объект 2', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(sokol).toBeVisible();
  await expect(
    chips.getByRole('button', { name: 'Снять фильтр «Метро: Тверская»' }),
  ).toBeVisible();
  await expect(page.locator('article.card')).toHaveCount(2);
  const expectedMetroFilters = {
    regionCode: 'moscow',
    dealType: 'sale',
    metroStations: ['Тверская', 'Сокол'],
    attributes: { metro_walk_minutes: { max: 12 } },
  };
  const map = page.getByLabel('Карта недвижимости');
  for (const { button, mode, path } of [
    { button: 'Карта', mode: 'map', path: '/api/v1/search/map' },
    { button: 'Список', mode: 'list', path: '/api/v1/search' },
  ]) {
    await test.step(`switch to ${mode} and verify POST ${path}`, async () => {
      const [response] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === path,
        ),
        page.getByRole('button', { name: button, exact: true }).click(),
      ]);
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject(
        expectedMetroFilters,
      );
      await expect(map).toHaveCount(mode === 'map' ? 1 : 0);
      await expect(sokol).toBeVisible();
      await expect(
        chips.getByRole('button', { name: 'Снять фильтр «Метро: Тверская»' }),
      ).toBeVisible();
      await expect(page.locator('article.card')).toHaveCount(2);
      const params = new URL(page.url()).searchParams;
      expect(params.get('mode')).toBe(mode);
      expect(JSON.parse(params.get('definition')!)).toMatchObject(
        expectedMetroFilters,
      );
    });
  }
  const filtered = page.waitForResponse((response) => {
    const request = response.request();
    if (
      request.method() !== 'POST' ||
      new URL(response.url()).pathname !== '/api/v1/search'
    )
      return false;
    const { metroStations } = request.postDataJSON() as SearchDefinition;
    return metroStations?.length === 1 && metroStations[0] === 'Тверская';
  });
  await sokol.click();
  const response = await filtered;
  expect(response.ok()).toBe(true);
  expect(
    (await response.json()).items.map(({ title }: { title: string }) => title),
  ).toEqual(['Тестовый объект 2']);
  await expect(sokol).toHaveCount(0);
  await expect(page.locator('article.card')).toHaveCount(1);
  await expect(
    page.getByRole('link', { name: 'Тестовый объект 2', exact: true }),
  ).toBeVisible();
  const query = JSON.parse(new URL(page.url()).searchParams.get('definition')!);
  expect(query).toMatchObject({
    regionCode: 'moscow',
    dealType: 'sale',
    metroStations: ['Тверская'],
    attributes: { metro_walk_minutes: { max: 12 } },
  });
});
