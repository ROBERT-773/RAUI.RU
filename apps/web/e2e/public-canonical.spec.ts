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

  await page.goto('/hotels');
  await expect(canonical).toHaveAttribute('href', `${origin}/hotels`);
});
