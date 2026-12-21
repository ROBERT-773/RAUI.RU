import { expect, test } from '@playwright/test';

test('home tracking links share the homepage canonical URL', async ({
  page,
}) => {
  const origin = new URL(process.env.SITE_URL ?? 'http://localhost:3000')
    .origin;
  const canonical = page.locator('head link[rel="canonical"]');

  for (const path of ['/', '/?utm_source=seo-check']) {
    await page.goto(path);
    await expect(canonical).toHaveAttribute('href', `${origin}/`);
  }

  await expect(page.locator('a[href^="/hotels"]')).toHaveCount(0);
});

test('retired hotel pages, media and sitemap return a real 404', async ({
  request,
}) => {
  for (const path of [
    '/hotels',
    '/hotels/cities/kazan',
    '/hotels/cosmos-arbat',
    '/hotels/amaks-perm.webp',
    '/sitemaps/hotels.xml',
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});

test('public navigation follows the canonical hierarchy with a single H1', async ({
  page,
}) => {
  const origin = new URL(process.env.SITE_URL ?? 'http://localhost:3000')
    .origin;
  for (const path of [
    '/services/apartment-prices',
    '/support/placement-rules',
    '/privacy',
  ]) {
    await page.goto(path + '?utm_source=seo-check');
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      origin + path,
    );
    await expect(page.locator('h1')).toHaveCount(1);
    const nav = page.getByRole('navigation', { name: 'Хлебные крошки' });
    await expect(nav).toBeVisible();
    const list = nav.locator('[itemtype="https://schema.org/BreadcrumbList"]');
    await expect(list.locator('a').first()).toHaveAttribute('href', '/');
    await expect(list.locator('[aria-current="page"]')).toBeVisible();
    const items = await list
      .locator('[itemprop="position"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('content')),
      );
    expect(items).toEqual(path === '/privacy' ? ['1', '2'] : ['1', '2', '3']);
  }
});

test('robots excludes parameterized search and results keep their noindex directive', async ({
  page,
  request,
}) => {
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  const lines = (await robots.text()).split(/\r?\n/);
  expect(lines).toContain('Disallow: /search?*');
  expect(lines).toContain('Disallow: /search/?*');
  expect(lines).not.toContain('Disallow: /search');

  await page.goto('/search?mode=map&region=moscow_oblast');
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, follow',
  );
});
