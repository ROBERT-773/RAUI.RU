import { expect, type Page } from '@playwright/test';

export async function openCabinetPersonalMenu(page: Page) {
  const sheet = page.getByRole('dialog', {
    name: 'Разделы кабинета',
    exact: true,
  });
  if (await sheet.isVisible()) return sheet;
  const mobile = page
    .getByRole('navigation', { name: 'Быстрая навигация кабинета' })
    .getByRole('button', { name: 'Ещё', exact: true });
  const desktop = page
    .locator('details > summary')
    .filter({ hasText: /^Личное и настройки$/u });
  await expect(mobile.or(desktop).filter({ visible: true })).toBeVisible();
  if (await mobile.isVisible()) {
    await mobile.click();
    await expect(sheet).toBeVisible();
    return sheet;
  }
  const menu = desktop.locator('..');
  if ((await menu.getAttribute('open')) === null) await desktop.click();
  return menu;
}
