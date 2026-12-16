import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Europe/Moscow' });

test('shows the festive offer and usable registration across desktop and mobile browsers', async ({
  page,
  isMobile,
}) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await page.goto('/');
  const offer = page.getByRole('region', {
    name: 'Разместите объявление бесплатно',
  });
  const timer = page.getByRole('timer', { name: 'До Нового года осталось' });
  const artworks = page.locator(
    'img[src="/raui-ded-moroz-hug.webp"], img[src="/raui-snegurochka-sitting.webp"]',
  );
  if (now >= new Date('2027-01-11T00:00:00+03:00')) {
    await expect(offer).toHaveCount(0);
    await expect(timer).toHaveCount(0);
    await expect(artworks).toHaveCount(0);
    return;
  }
  await expect(artworks).toHaveCount(2);
  for (const artwork of await artworks.all()) {
    await expect(artwork).toBeVisible();
    await expect
      .poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThan(2);
  if (now >= new Date('2027-01-01T00:00:00+03:00')) {
    await expect(offer).toHaveCount(0);
    await expect(timer).toHaveCount(0);
    return;
  }
  await expect(offer).toBeVisible();
  await expect(timer.locator('strong')).toHaveCount(4);
  const animation = page.getByRole('button', { name: 'Анимация' });
  await expect(animation).toHaveAttribute('aria-pressed', 'true');
  await animation.click();
  await expect(animation).toHaveAttribute('aria-pressed', 'false');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(animation).toHaveCount(0);

  const registration = offer.getByRole('link', { name: 'Зарегистрироваться' });
  if (isMobile) await registration.tap();
  else await registration.click();
  await expect(page).toHaveURL(/\/account\?action=register$/);
  await expect(
    page.getByRole('dialog', { name: 'Регистрация на РАУИ' }),
  ).toBeVisible();
});
