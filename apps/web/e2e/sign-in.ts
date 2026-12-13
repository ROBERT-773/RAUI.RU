import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';

export function readFixturePassword(): string {
  const password = process.env.RAUI_E2E_FIXTURE_PASSWORD;
  if (!password) {
    throw new Error('Run this test through the RAUI product E2E runner.');
  }
  return password;
}

export function createScenarioPassword(): string {
  return randomBytes(24).toString('base64url');
}

export async function checkSignupDocuments(page: Page) {
  for (const name of [
    /Я принимаю Пользовательское соглашение/,
    /ознакомился с политикой обработки персональных данных/,
    /Я согласен с правилами размещения объявлений и условиями оказания услуг/,
  ])
    await page.getByRole('checkbox', { name }).check();
}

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
