import type { Page } from '@playwright/test';

export async function continueWithIdentifier(page: Page, identifier: string) {
  await page
    .getByRole('textbox', { name: /^(Email или ID|Email, ID или телефон)$/ })
    .fill(identifier);
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
}

export async function openSignInOptions(page: Page) {
  await page
    .getByRole('dialog', { name: 'Вход или регистрация', exact: true })
    .getByText('Другой способ', { exact: true })
    .click();
}
